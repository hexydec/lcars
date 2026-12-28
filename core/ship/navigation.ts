import { changeAlert } from "../alert.ts";
import type { Command } from "../command.ts";
import config from "../config.ts";
import { broadcast } from "../events.ts";
import { prepare, push } from "../narrate.ts";
import { baySpot, chartedName, describeSystem, discover, distance, edgeOf, findPlace, findSystem, findWormhole, known, mainPlanet, nearest, nearestStarbase, placeSpot, spot, stationSpot, systems, systemName, wormholeName, wormholeSpot, wormholesOf, type Place, type Position, type Station, type System, type Wormhole } from "../starmap.ts";
import { ask, conditionReplies, release, state } from "../state.ts";
import { digits, numberWords } from "../words.ts";
import { clearing, lineUp } from "../../shared/dock.ts";
import { atWarp, berthing, drawnFrom, drawnTime, gatherFor, reach, shortest, turnFor, unberthing, way } from "../../shared/motion.ts";
import { impulseName, shipTime, speedName, spokenList } from "../../shared/spoken.ts";
import { contactsIn, findContact, type Contact } from "./contacts.ts";
import { impulseSpeed, inSpace, journeyHours, lightYears, warpSpeed } from "./measures.ts";
import { offlineList, shielded } from "./damage.ts";
import { berth, currentCourse, currentTransit, destinationName, dockedStation, drawnIn, here, legOf, online, orbitedPlanet, progress, settled, ship, type At, type Course, type Destination, type Speed } from "./model.ts";
import { shipCommand, update } from "./view.ts";

// how far short of a planet or station the ship drops out of warp, in the system's units, or half way on a shorter warp hop
const approach = 1;

// how far short of a station, a wormhole or a sensor contact the ship stops when it approaches one, in the system's units
const standoff = 0.25;

// the least time the ship takes to line up behind a station's docking bay before gliding in, however near it starts, in seconds
const lineUpLeast = 5;

// the least time the ship takes at impulse to settle into orbit of a planet, however near it starts, in seconds, so the planet grows as
// the ship slows into orbit rather than rushing up
const orbitLeast = 10;

// how far past a wormhole's far mouth the ship drops out of warp as it emerges, in the system's units
const beyond = 0.25;

// how far either side of the ship's heading the main viewer sees, in radians
const field = 0.6;

// how near a place in the system has to be for the ship to go there at full impulse when no speed is given, rather than on a warp hop,
// in the system's units
const nearby = 0.5;

// how long the computer waits to be told where to go on arriving at the edge of a system
const chooseFor = 120000;

// how fast a wormhole's pull draws the ship in, as a fraction of full impulse, before it speeds up into the mouth, and how often the helm checks for one, in
// milliseconds
const pullSpeed = 0.15;
const pullCheck = 250;

// how long a moment the ship's speed is measured over, in seconds
const sample = 0.05;

const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

// the words for setting a course: set, plotted, charted, laid in, changed or altered, in any tense, as speech recognition hears
// "lay in a course" as "laying a course", or a heading, as in "set a heading for Vulcan"
export const courseWords = "(?:(?:set|setting|plot|plots|plotting|plotted|chart|charting|charted|lay|lays|laying|laid|change|changing|alter|altering|make|making|program|programme|enter|input)(?: in)?(?: our| us| new)? )?(?:course|heading)";

// the words for going somewhere: setting a course, or as in "take us", "head" or "go", and the words that may follow them before the
// place, as in "back to", "for" or "into orbit of"
export const goWords = `${courseWords}|lay in|plot|take us|bring us|get us|head|navigate|go|return|travel|fly|proceed`;
export const towards = "(?: back)?(?: for| to| towards| toward| into orbit of)?";

let arrival: NodeJS.Timeout | undefined,
		jumping: NodeJS.Timeout | undefined,
		emerging: NodeJS.Timeout | undefined,
		drawn: NodeJS.Timeout | undefined;

// wait for the ship to jump to warp, to be drawn into a wormhole's mouth it is bound for, unless its pull drew it, to arrive, and to
// emerge from a wormhole, or arrive and emerge now if it was due while the computer was off
function schedule(): void {
	const course = currentCourse(),
			passage = currentTransit();
	clearTimeout(arrival);
	clearTimeout(jumping);
	clearTimeout(emerging);
	clearTimeout(drawn);
	if (course && drawnIn(course) && !course.pulled && drawnFrom(legOf(course)) * 1000 > Date.now()) {
		drawn = setTimeout(drawing, drawnFrom(legOf(course)) * 1000 - Date.now());
	}
	if (course && course.jumps !== null && course.jumps > Date.now()) {
		jumping = setTimeout(jump, course.jumps - Date.now());
	}
	if (course) {
		arrival = setTimeout(arrive, Math.max(0, course.arrives - Date.now()));
	}
	if (passage) {
		emerging = setTimeout(emerge, Math.max(0, passage.emerges - Date.now()));
	}
}

// the one place where the ship is changes: leaving the edge of a system ends the question of where in it to go, and the ship waits
// for what comes next where it is now
function moveTo(next: At): void {
	if (ship.at.state === "edge" && next.state !== "edge" && state.question.state === "destination") {
		release();
	}
	ship.at = next;
	schedule();
}

// jump to warp, leaving the system, as the interface shows it
function jump(): void {
	broadcast({ type: "effect", sound: "warp" });
	update();
}

// where a destination lies within its system: its sensor contact, planet, station or wormhole, or the system's star
function spotOf(destination: Destination): Position {
	const system = findSystem(destination.system)!;
	const planet = system.planets.find(item => item.name === destination.planet) ?? null;
	const station = system.stations?.find(item => item.name === destination.station) ?? null;
	const wormhole = system.wormholes?.find(item => item.name === destination.wormhole) ?? null;
	const contact = destination.contact ? findContact(system.name, destination.contact) : null;
	return contact?.at ?? placeSpot({ system, planet, station, wormhole });
}

// whether a destination is somewhere in its system, rather than the system itself
function inSystem(destination: Destination): boolean {
	return Boolean(destination.planet || destination.station || destination.wormhole || destination.contact);
}

// the point part way from one place to another
function between(from: Position, to: Position, done: number): Position {
	return { x: from.x + (to.x - from.x) * done, y: from.y + (to.y - from.y) * done };
}

// the point a distance short of a place, coming at it along a heading
function before(spot: Position, heading: number, gap: number): Position {
	return { x: spot.x - Math.cos(heading) * gap, y: spot.y - Math.sin(heading) * gap };
}

// where a course within a system is bound: the destination itself, or short of it when approaching it
function goalOf(destination: Destination, heading: number, short: boolean): Position {
	return short ? before(spotOf(destination), heading, standoff) : spotOf(destination);
}

// whether the ship is at warp on its course now
function warped(course: Course): boolean {
	return atWarp(legOf(course), Date.now() / 1000);
}

// where the ship is now: the system it is in and its place in it, part way along a leg within it, at impulse or on a hop at warp, or
// gathering speed to jump to warp for another system; where it is at rest in a system; or in no system, at warp between systems,
// passing through a wormhole or in deep space
export function whereNow(): { system: string | null; local: Position | null } {
	const course = currentCourse(),
			rest = settled();
	if (course && course.origin && course.start && (course.origin === course.system || !warped(course))) {
		const origin = findSystem(course.origin)!,
				target = findSystem(course.system)!,
				end = inSpace({ x: target.x - origin.x, y: target.y - origin.y }, course.end);
		return { system: course.origin, local: between(course.start, end, way(legOf(course), distance(course.start, end), Date.now() / 1000)) };
	} else if (rest) {
		return rest;
	}
	return { system: null, local: null };
}

// a sensor contact in the system the ship is in now, by name, or the one there when none is given, or null
export function contactHere(name: string | null): Contact | null {
	const now = whereNow().system;
	return now ? findContact(now, name) : null;
}

// how far the nearest sensor contact in the system the ship is in lies from where it is now, in the system's units, or Infinity when
// there is none
export function contactRange(): number {
	const now = whereNow();
	return now.system && now.local ? Math.min(...contactsIn(now.system).map(contact => distance(now.local!, contact.at))) : Infinity;
}

// how fast the ship is moving in its system now, in the system's units each second, or 0 at rest
function speedNow(): number {
	const course = currentCourse(),
			time = Date.now() / 1000;
	if (course && course.start && course.origin === course.system) {
		const leg = legOf(course),
				span = distance(course.start, course.end);
		return span * (way(leg, span, time) - way(leg, span, time - sample)) / sample;
	}
	return 0;
}

// stop where the ship is, when it is under way or passing through a wormhole: holding position in its system, or at rest in deep space
export function halt(): void {
	const now = whereNow();
	if (ship.at.state === "underway" || ship.at.state === "transit") {
		ship.position = here();
		moveTo(now.system && now.local ? { state: "holding", system: now.system, local: now.local } : { state: "space" });
	}
}

// the direction of a course from where the ship is: within the system to the planet or station, or across the chart to another
// system, keeping the heading when the destination is where the ship is
function bearing(destination: Destination, within: Position | null): number {
	const from = within ?? here();
	const to = within ? spotOf(destination) : findSystem(destination.system)!;
	return from.x === to.x && from.y === to.y ? ship.heading : Math.atan2(to.y - from.y, to.x - from.x);
}

// where a course ends within the system it is bound for: at impulse, lined up behind the docking bay of the station it docks at, at
// the planet, or short of where it approaches; at warp, short of it on the way in, or half way to it on a short hop from a place in
// the system, or at the edge of the system when none is named
function endOf(destination: Destination, heading: number, warp: number, hop: Position | null, short: boolean): Position {
	const system = findSystem(destination.system)!;
	const station = !warp && !short ? system.stations?.find(item => item.name === destination.station) : undefined;
	const spot = goalOf(destination, heading, short);
	const gap = hop ? Math.min(approach, distance(hop, spot) / 2) : approach;
	const edge = edgeOf(system);
	return station ? baySpot(system, station, lineUp)
		: !warp ? spot
		: inSystem(destination) ? before(spot, heading, gap)
		: { x: -Math.cos(heading) * edge, y: -Math.sin(heading) * edge };
}

// where a course is bound, without the rest of it
function boundFor(course: Destination): Destination {
	return { system: course.system, planet: course.planet, station: course.station, wormhole: course.wormhole, contact: course.contact };
}

function same(a: Destination, b: Destination): boolean {
	return a.system === b.system && a.planet === b.planet && a.station === b.station && a.wormhole === b.wormhole && a.contact === b.contact;
}

// how far a journey has come, from 0 to 1, as a new leg of it begins: none for a new journey, or as much as the leg before it covered
function doneBy(previous: Course | null): number {
	return previous ? previous.done + previous.share * progress(previous) : 0;
}

// the station the ship is docked at, and its system, or null
export function dockedAt(): { system: System; station: Station } | null {
	const at = ship.at,
			system = at.state === "docked" ? findSystem(at.system)! : null,
			station = at.state === "docked" ? system?.stations?.find(item => item.name === at.station) : undefined;
	return system && station ? { system, station } : null;
}

// where a new course begins: clear of the front of the docking bay the ship is in, which it glides out of first, or where it is now
function startOf(): { system: string | null; local: Position | null } {
	const dock = dockedAt();
	return dock ? { system: dock.system.name, local: baySpot(dock.system, dock.station, clearing) } : whereNow();
}

// where a journey begins, as said: the station or planet the ship is at, the system it is in, or deep space
function whereFrom(): string {
	const now = whereNow().system;
	return dockedStation() ?? orbitedPlanet() ?? (now ? systemName(findSystem(now)!) : "deep space");
}

// the course from where the ship is, and its heading, as the main viewer shows it: turning to face where it is going, then at impulse moving within
// the system, or at warp gathering speed and jumping to warp, unless it is at warp already, to another system or on a hop within this
// one; each leg takes as long as its distance at its speed; a new leg of the same journey, such as at a new speed or on from where it
// dropped out of warp, keeps where the journey began and how much of it is done; approaching, it ends short of where it is bound;
// leaving a dock, the ship first clears the docking bay, and docking at impulse, it ends gliding into the station's bay
function plot(destination: Destination, warp: number, impulse: number, carried: Course | null, short: boolean, pulled: boolean): { course: Course; heading: number } {
	const now = startOf();
	const underway = currentCourse();
	const previous = carried ?? (underway && same(underway, destination) ? underway : null);
	const within = now.system === destination.system ? now.local : null;
	const heading = bearing(destination, within);
	const end = endOf(destination, heading, warp, within, short);
	const goal = goalOf(destination, heading, short);
	const system = findSystem(destination.system)!;
	const from = now.system && now.local ? inSpace(findSystem(now.system)!, now.local) : inSpace(here());
	const span = distance(from, inSpace(system, end));
	const left = distance(from, inSpace(system, goal));
	const done = doneBy(previous);
	const clears = ship.at.state === "docked" ? unberthing * 1000 : 0,
			berths = destination.station && !warp && !short ? berthing * 1000 : 0,
			orbits = Boolean(destination.planet && !destination.station && !short);
	const departs = Date.now();
	const moves = departs + clears + (pulled ? 0 : turnFor(ship.heading, heading) * 1000);
	const jumps = warp && !(underway && warped(underway)) ? moves + gatherFor * 1000 : null;
	const course: Course = {
		...destination,
		short,
		pulled,
		leaving: previous?.leaving ?? whereFrom(),
		done,
		share: left > 0 ? (1 - done) * Math.min(1, span / left) : 1 - done,
		after: warp && inSystem(destination) ? Math.max(orbits ? orbitLeast : 0, distance(end, goal) / impulseSpeed(1)) * 1000 : 0,
		from: here(),
		origin: now.system,
		start: now.local,
		end,
		warp,
		impulse,
		departs,
		moves,
		jumps,
		initial: pulled && span > 0 ? Math.max(0, speedNow() * Math.cos(heading - ship.heading)) / span : 0,
		clears,
		berths,
		arrives: (jumps ?? moves) + (drawnIn({ wormhole: destination.wormhole, warp, short }) ? drawnTime(span / impulseSpeed(impulse))
			: berths ? Math.max(lineUpLeast, span / impulseSpeed(impulse))
			: orbits && !warp ? Math.max(orbitLeast, span / impulseSpeed(impulse))
			: span / (warp ? warpSpeed(warp) : impulseSpeed(impulse))) * 1000 + berths
	};
	return { course, heading };
}

// set the ship on its way from where it is, with what will be said on arriving voiced ahead of time, drawn in by a wormhole's pull
// when it is
function setOff(destination: Destination, warp: number, impulse: number, short: boolean, carried: Course | null = null, pulled = false): void {
	const plotted = plot(destination, warp, impulse, carried, short, pulled);
	ship.heading = plotted.heading;
	ship.position = plotted.course.from;
	ship.helm = { destination: null, speed: null, dock: false };
	ship.magnify = 1;
	moveTo({ state: "underway", course: plotted.course });
	prepareArrival(plotted.course);
}

// the places in a system the ship can go to: its planets, then its stations, then the wormholes on the chart
function choices(system: System): Place[] {
	return [
		...system.planets.map(planet => ({ system, planet, station: null, wormhole: null })),
		...(system.stations ?? []).map(station => ({ system, planet: null, station, wormhole: null })),
		...wormholesOf(system).map(wormhole => ({ system, planet: null, station: null, wormhole }))
	];
}

function placeName(place: Place): string {
	return place.wormhole ? `the ${place.wormhole.name}` : place.station?.name ?? place.planet?.name ?? systemName(place.system);
}

// the place last asked about, as in "tell me about Bajor", that a course is set for when none is named
let mentioned: Place | null = null;

export function mention(place: Place): void {
	mentioned = place;
}

// the name of the place last asked about, or "" when none has been
export function lastMentioned(): string {
	return mentioned ? placeName(mentioned) : "";
}

// the answer to where in a system to go, while the ship waits at its edge: one of its planets, stations or wormholes by name, or by its place
// in the list, as in "Vulcan", "the second planet" or "number two", alone or as an order, such as "take us to Vulcan"; a station is
// held near unless the order is to dock at it
function choosing(system: System): Command {
	const options = choices(system);
	return shipCommand("helm", said => {
		const docking = /^dock (?:at|with) /.test(said.words),
				words = said.words.replace(new RegExp(`^(?:(?:${goWords})${towards}|(?:standard )?orbit(?: of| around)?|dock (?:at|with)) `), "");
		const [, ordinal = "", number = ""] = /^(?:(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?: one| planet| station| option)?|(?:planet|number|option) (\w+))$/.exec(words) ?? [];
		const place = lookUp(words);
		const index = ordinal ? ordinals.indexOf(ordinal) : number ? Number(numberWords[number] ?? number) - 1 : -1;
		const chosen = place && place.system === system && (place.planet || place.station || place.wormhole) ? place : options[index] ?? null;
		return chosen && ship.at.state === "edge" && ship.at.system === system.name ? reply => {
			release(true);
			depart(destinationOf(chosen), speedFor(destinationOf(chosen), null), Boolean(chosen.station) && !docking, reply);
		} : null;
	});
}

// how a course ends: at warp, going on at full impulse to the place asked for, holding where it drops out without impulse engines to go
// on, or at the edge of the system, asking where in it to go when there are places to choose; within a system, holding position short
// of what it approached, entering a wormhole, or at the place itself
type Ending = "onward" | "stranded" | "choosing" | "edge" | "short" | "wormhole" | "place";

function ending(course: Course): Ending {
	return course.warp && inSystem(course) && online("impulse") ? "onward"
		: course.warp && inSystem(course) ? "stranded"
		: course.warp && choices(findSystem(course.system)!).length ? "choosing"
		: course.warp ? "edge"
		: course.short ? "short"
		: course.wormhole ? "wormhole"
		: "place";
}

// what the computer says at the end of a course, by how it ends, and nothing entering a wormhole
function arrivalSpeech(course: Course): string {
	const system = findSystem(course.system)!,
			options = choices(system),
			onward = destinationName(course),
			end = ending(course);
	return end === "stranded" ? `Dropping out of warp, short of ${onward}. ${offlineList(["impulse"])}`
		: end === "onward" && course.origin === course.system ? `Dropping out of warp. Proceeding to ${onward} at full impulse.`
		: end === "onward" ? `We have arrived at ${systemName(system)}. Proceeding to ${onward} at full impulse.`
		: end === "choosing" ? `We have arrived at the edge of ${systemName(system)}. Which ${options.some(option => !option.planet) ? "destination" : "planet"}? ${spokenList(options.map(placeName), "disjunction")}.`
		: end === "edge" ? `We have arrived at ${systemName(system)}.`
		: end === "short" ? `Holding position near ${onward}.`
		: end === "wormhole" ? ""
		: `We have arrived at ${onward}.${course.station ? " Docking complete." : " We are in standard orbit."}`;
}

// voice ahead of time what the computer will say as the ship is drawn into a wormhole's mouth, at the end of a course, and at the end of
// the leg at impulse after it when it goes on from where it drops out of warp, so it is said at once
function prepareArrival(course: Course): void {
	[
		course.wormhole && !course.short ? drawnWarning() : "",
		arrivalSpeech(course),
		ending(course) === "onward" ? arrivalSpeech({ ...course, warp: 0 }) : ""
	].filter(Boolean).forEach(prepare);
}

// enter a wormhole's mouth with its sound, leaving the system, at the highest warp factor through it, and dropping out of warp to
// emerge past its other mouth, clear of that mouth's pull, facing into the far system, towards its main planet or else its star
export function enterWormhole(system: System, wormhole: Wormhole): void {
	const far = findSystem(wormhole.to)!,
			other = far.wormholes!.find(item => item.name === wormhole.name)!,
			mouth = wormholeSpot(far, other),
			main = mainPlanet(far),
			inwards = main ? spot(far, main.name) : { x: 0, y: 0 },
			heading = Math.atan2(inwards.y - mouth.y, inwards.x - mouth.x),
			warp = config.ship.maxWarp,
			end = before(mouth, heading, -beyond - (other.pull ?? 0)),
			span = reach({ warp, departs: 0, moves: 0, jumps: 0, arrives: wormhole.seconds, drawn: false, initial: 0, clears: 0, berths: 0 }, warpSpeed(warp)),
			enters = Date.now();
	ship.position = { x: system.x, y: system.y };
	ship.heading = heading;
	moveTo({ state: "transit", transit: { wormhole: wormhole.name, to: wormhole.to, start: before(end, heading, span), mouth, end, warp, enters, emerges: enters + wormhole.seconds * 1000 } });
	broadcast({ type: "effect", sound: "wormhole" });
	update();
}

// emerge from the wormhole's other mouth, adding the system and the wormhole to the chart when they were hidden
function emerge(): void {
	const transit = currentTransit()!,
			system = findSystem(transit.to)!,
			entered = enteredMouth(),
			came = wormholeName(entered),
			charted = known(system),
			added = [charted ? "" : system.name, known(entered) ? "" : `the ${entered.name}`].filter(Boolean);
	[system, entered].filter(item => !known(item)).forEach(item => discover(item.name));
	ship.position = { x: system.x, y: system.y };
	moveTo({ state: "holding", system: system.name, local: transit.end });
	broadcast({ type: "effect", sound: "warpExit" });
	push(`We have emerged from ${came} in ${charted ? systemName(system) : "an uncharted system"}.${added.length ? ` Adding ${spokenList(added, "conjunction")} to the star charts.` : ""}`);
	update();
}

// the wormhole mouth whose pull the ship has come within, at impulse or at rest in the system it is in, unless one is drawing it
// in already, it is on its way into that mouth, or the ship has been lost, or null when there is none
function pulling(): { system: System; wormhole: Wormhole } | null {
	const now = whereNow(),
			course = currentCourse(),
			system = now.system && now.local && !ship.lost && !course?.pulled && !(course && warped(course)) ? findSystem(now.system)! : null,
			wormhole = system?.wormholes?.find(item => item.pull && !(course?.wormhole === item.name && !course.short) && distance(now.local!, wormholeSpot(system, item)) <= item.pull) ?? null;
	return system && wormhole ? { system, wormhole } : null;
}

// what the computer says as the ship is drawn into a wormhole's mouth: yellow alert, which raises the shields, unless the ship is on
// alert already, the stress on the hull, and raising shields when they are down on alert
function drawnWarning(): string {
	const calm = state.condition === "normal";
	return [calm ? conditionReplies.yellow : "", "Warning: hull stress has exceeded 400 kilodynes.", shielded(ship) || calm ? "" : "Recommend raising shields."].filter(Boolean).join(" ");
}

// warn as the ship begins to be drawn into a wormhole's mouth, going to yellow alert unless the ship is on alert already
function drawing(): void {
	const said = drawnWarning();
	if (state.condition === "normal") {
		changeAlert("yellow");
	}
	push(said);
	update();
}

// a wormhole with a pull draws the ship in as it comes within it, drawing it from the speed it was going into its mouth, with a warning
function pullIn(): void {
	const pull = pulling();
	if (pull) {
		setOff({ system: pull.system.name, planet: null, station: null, wormhole: pull.wormhole.name, contact: null }, 0, pullSpeed, false, null, true);
		drawing();
	}
}

// the wormhole mouth whose forces are on the ship: the one it is passing through from, or the one drawing it in, for as long as a
// wormhole's pull has it or over the last seconds of going in at impulse, or null when there is none
export function exposure(): Wormhole | null {
	const course = currentCourse(),
			drawing = course !== null && drawnIn(course) && (course.pulled || Date.now() / 1000 >= drawnFrom(legOf(course)));
	return ship.at.state === "transit" ? enteredMouth() : drawing ? findSystem(course.system)!.wormholes!.find(item => item.name === course.wormhole)! : null;
}

// the mouth of the wormhole the ship went into, which it is passing through
function enteredMouth(): Wormhole {
	const transit = currentTransit()!;
	return systems.flatMap(system => system.wormholes ?? []).find(item => item.name === transit.wormhole && item.to === transit.to)!;
}

// what has hold of the ship, or null when nothing has: passing through a wormhole, or a wormhole's pull drawing it in
function grip(): string | null {
	return ship.at.state === "transit" ? `We are inside ${wormholeName(enteredMouth())}.`
		: currentCourse()?.pulled ? "The graviton pull is too strong."
		: null;
}

// why the helm can't be given orders, or null when it can
function helpless(): string | null {
	const held = grip();
	return held ? `Unable to comply. ${held}` : null;
}

// whether the ship could set off, as asked "can we go to warp": what holds it, the engines that are offline, or that it can, and how fast
export function helmReady(): string {
	const held = grip(),
			offline = (["warp", "impulse"] as const).filter(part => !online(part)),
			station = dockedStation();
	return held ? `Negative. ${held}`
		: offline.length === 2 ? `Negative. ${offlineList(offline)}`
		: offline[0] === "warp" ? `Impulse only. ${offlineList(offline)}`
		: offline[0] === "impulse" ? `Warp only, up to warp ${config.ship.maxWarp}. ${offlineList(offline)}`
		: `Affirmative. We can go to warp ${config.ship.maxWarp}${station ? `, once released from ${station}` : ""}.`;
}

// arrive at the end of a course: at warp, short of the place asked for, going straight on to it at full impulse, or at the edge of
// the system asking which when none was; within a system, holding position short of what it approached, entering the wormhole, or in
// orbit of the planet or docked at the station
function arrive(): void {
	const course = currentCourse()!,
			system = findSystem(course.system)!,
			station = system.stations?.find(item => item.name === course.station),
			end = ending(course),
			said = arrivalSpeech(course);
	ship.position = { x: system.x, y: system.y };
	if (course.warp) {
		broadcast({ type: "effect", sound: "warpExit" });
	}

	// where the ship comes to rest: at the edge of the system, docked at the station, in orbit of the planet, or holding position
	if (end === "choosing" || end === "edge") {
		moveTo({ state: "edge", system: system.name, local: course.end });
	} else if (end === "place" && station) {
		const docking = berth(system, station);
		ship.heading = docking.heading;
		moveTo({ state: "docked", system: system.name, station: station.name, local: docking.local });
	} else if (end === "place" && course.planet) {
		moveTo({ state: "orbit", system: system.name, planet: course.planet, local: course.end });
	} else {
		moveTo({ state: "holding", system: system.name, local: course.end });
	}

	// what it does next: going on at impulse, asking where to go, or entering the wormhole
	if (end === "onward") {
		setOff(boundFor(course), 0, 1, course.short, course);
	} else if (end === "choosing") {
		ask({ state: "destination", system: system.name, answer: choosing(system) }, chooseFor);
	} else if (end === "wormhole") {
		enterWormhole(system, system.wormholes!.find(item => item.name === course.wormhole)!);
	}
	if (said) {
		push(said);
	}
	update();
}

// set off for a destination, or to approach it, stopping short: at impulse within the system the ship is in, or on a warp hop within
// it, or at warp to another
export function depart(destination: Destination, speed: Speed, short: boolean, reply: string[]): void {
	const system = findSystem(destination.system)!,
			at = ship.at,
			now = whereNow(),
			leaving = [at.state === "docked" ? "Releasing docking clamps." : "", at.state === "orbit" ? "Breaking orbit." : ""].filter(Boolean),
			local = now.system === destination.system,
			going = short ? "Approaching" : "Moving to",
			held = helpless();
	if (held) {
		reply.push(held);
	} else if ("warp" in speed && !online("warp")) {
		reply.push(`Unable to comply. ${offlineList(["warp"])}`);
	} else if ("impulse" in speed && !online("impulse")) {
		reply.push(`Unable to comply. ${offlineList(["impulse"])}`);
	} else if (local && at.state === "docked" && destination.station === at.station) {
		reply.push(`We are already docked at ${at.station}.`);
	} else if (local && at.state === "orbit" && destination.planet === at.planet && !destination.station) {
		reply.push(`We are already in orbit of ${at.planet}.`);
	} else if (local && !inSystem(destination)) {
		reply.push(`We are already in ${systemName(system)}.`);
	} else if (local && short && at.state !== "underway" && now.local && distance(now.local, spotOf(destination)) <= standoff * 1.1) {
		reply.push(`We are holding position near ${destinationName(destination)}.`);
	} else if (local && "impulse" in speed) {
		reply.push(...leaving, `${going} ${destinationName(destination)} at ${impulseName(speed.impulse)}.`);
		setOff(destination, 0, speed.impulse, short);
	} else if (local && "warp" in speed) {
		reply.push(...leaving, `${going} ${destinationName(destination)} at warp ${speed.warp}.`);
		setOff(destination, speed.warp, 0, short);
	} else if ("warp" in speed) {
		const span = distance(here(), system);
		reply.push(...leaving, `Engaging at warp ${speed.warp}. Distance ${lightYears(span)}. Estimated arrival at ${destinationName(destination)} in ${shipTime(journeyHours(span, speed.warp))}.`);
		setOff(destination, speed.warp, 0, short);
	} else {
		ship.helm.speed = null;
		reply.push(`Unable to comply. ${destinationName(destination)} is beyond impulse range. Please specify a warp speed.`);
	}
}

// what the helm has been told, as said when an order doesn't engage: the course and the speed given, and the journey once it has both
function laidIn(course: boolean, speed: boolean): string[] {
	const { destination, speed: set } = ship.helm;
	const system = destination ? findSystem(destination.system)! : null;
	const span = system ? distance(here(), system) : 0;
	const local = destination?.system === whereNow().system;
	const pace = set ? `${"warp" in set ? speedName(set.warp, 0) : speedName(0, set.impulse)}.` : "";
	const ready = destination && set && "warp" in set && !local ? `Arrival in ${shipTime(journeyHours(span, set.warp))} once we engage.`
		: destination && set && local ? "Ready to engage." : "";
	return [
		course && destination ? `Course laid in for ${destinationName(destination)}${local ? "" : `, ${lightYears(span)} away`}.` : "",
		speed ? pace : "",
		ready
	].filter(Boolean);
}

// the speed to go at: the one given, or else full impulse to somewhere near in the system, a warp hop to anywhere further in it, and
// cruising warp to another system
export function speedFor(destination: Destination, speed: Speed | null): Speed {
	const now = whereNow();
	const within = now.system === destination.system ? now.local : null;
	return speed ?? (within && distance(within, spotOf(destination)) < nearby ? { impulse: 1 }
		: within ? { warp: config.ship.systemWarp }
		: { warp: config.ship.cruisingWarp });
}

// the warp factor asked for: "maximum warp", "warp 9.2", "warp nine point two", or cruising speed when none is given
export function warpFactor(text: string): number {
	const given = /\d+(?:\.\d+)?/.exec(digits(text));
	return /\bmax/.test(text) ? config.ship.maxWarp : given ? Number(given[0]) : config.ship.cruisingWarp;
}

// a speed as asked for: "full impulse", "half impulse", "one quarter impulse", "maximum warp", "warp 9.2" or "warp nine point two"
export function speedOf(text: string): Speed {
	return /impulse/.test(text) ? { impulse: /half/.test(text) ? 0.5 : /quarter/.test(text) ? 0.25 : 1 } : { warp: warpFactor(text) };
}

// the course laid in at the helm, before it is engaged: where it would set off from and go to, at what speed, how long it would take,
// in milliseconds, or null when it cannot be done at that speed, as at impulse to another system, and how long the leg at impulse
// after it takes, when it drops out of warp short of a planet, station or wormhole
export function laidInCourse(): { leaving: string; to: string; warp: number; impulse: number; takes: number | null; after: number } | null {
	const destination = ship.helm.destination;
	const speed = destination ? speedFor(destination, ship.helm.speed) : null;
	if (destination && speed) {
		const warp = "warp" in speed ? speed.warp : 0;
		const impulse = "impulse" in speed ? speed.impulse : 0;
		const course = warp || destination.system === whereNow().system ? plot(destination, warp, impulse, null, Boolean(destination.station) && !ship.helm.dock, false).course : null;
		return { leaving: course?.leaving ?? whereFrom(), to: destinationName(destination), warp, impulse, takes: course ? course.arrives - course.departs : null, after: course?.after ?? 0 };
	}
	return null;
}

// the mouth of a wormhole on the chart that is a shorter way to a destination than flying there, as for a system in another quadrant
function shortcut(destination: Destination): Place | null {
	const target = findSystem(destination.system)!;
	const from = here();
	const routes = systems.flatMap(system => wormholesOf(system).map(wormhole => ({
		place: { system, planet: null, station: null, wormhole },
		span: distance(from, system) + distance(findSystem(wormhole.to)!, target)
	})));
	return routes.filter(route => route.span < distance(from, target)).sort((a, b) => a.span - b.span)[0]?.place ?? null;
}

// helm orders, given together or one at a time: a destination, a speed, and "engage", which sets off at the speed given, or else as
// the helm chooses; under way, a new speed alone takes effect at once on the course, from where the ship is, unless another course
// has been laid in; a station is held near unless the course is to dock at it; a destination a wormhole is the way to is refused with
// the wormhole to take, and nothing is done in a wormhole
export function helm(destination: Destination | null, speed: Speed | null, engage: boolean, reply: string[], dock = false): void {
	const around = destination ? shortcut(destination) : null;
	const held = helpless();
	if (held) {
		reply.push(held);
	} else if (speed && "warp" in speed && speed.warp > config.ship.maxWarp) {
		reply.push(`Unable to comply. Maximum warp is ${config.ship.maxWarp}.`);
	} else if (speed && "warp" in speed && speed.warp < 1) {
		reply.push("Unable to comply. The warp factor must be at least 1.");
	} else if (destination && around) {
		const name = destinationName(destination);
		reply.push(`Unable to comply. ${name[0].toUpperCase()}${name.slice(1)} is ${lightYears(distance(here(), findSystem(destination.system)!))} away. The way there is through ${placeName(around)}, in ${systemName(around.system)}.`);
	} else {
		const course = currentCourse();
		const underway = course ? boundFor(course) : null;
		const again = !destination && !ship.helm.destination && underway !== null;
		const go = engage || (again && speed !== null);
		ship.helm = { destination: destination ?? ship.helm.destination ?? underway, speed: speed ?? ship.helm.speed, dock: destination ? dock : ship.helm.dock };
		const set = ship.helm;
		if (go && set.destination) {
			depart(set.destination, speedFor(set.destination, set.speed), set.destination === underway ? course!.short : Boolean(set.destination.station) && !set.dock, reply);
		} else if (engage) {
			reply.push(...laidIn(false, speed !== null), "Please specify a destination.");
		} else {
			reply.push(...laidIn(destination !== null, speed !== null));
		}
	}
}

// the planet nearest the ship in the system it is in, of a class when one is asked for, as in "the planet" or "the class M planet",
// leaving out moons, or null when the ship is in no system or the system has none
function nearestPlanet(planetClass: string | null): Place | null {
	const now = whereNow();
	const system = now.system && now.local ? findSystem(now.system) : null;
	const planets = system?.planets.filter(planet => !planet.moon && (planetClass === null || planet.class === planetClass.toUpperCase())) ?? [];
	const planet = planets.sort((a, b) => distance(now.local!, spot(system!, a.name)) - distance(now.local!, spot(system!, b.name)))[0];
	return planet ? { system: system!, planet, station: null, wormhole: null } : null;
}

// a place asked for by name, the nearest starbase, the nearest planet in the system, of a class when one is given, as "class M planet"
// or "M class planet", or the nearest mouth of a wormhole
export function lookUp(name: string): Place | null {
	const planet = /^(?:nearest |closest )?(?:class (\w) |(\w) class )?planet$/.exec(name);
	return /^(?:nearest |closest )?star ?base$/.test(name) ? nearestStarbase(here())
		: planet ? nearestPlanet(planet[1] ?? planet[2] ?? null)
		: findWormhole(name, here()) ?? findPlace(name);
}

export function destinationOf(place: Place): Destination {
	return { system: place.system.name, planet: place.planet?.name ?? null, station: place.station?.name ?? null, wormhole: place.wormhole?.name ?? null, contact: null };
}

// approach something, by name or the sensor contact in the system when none is given: a contact or a wormhole here by moving in at
// full impulse, unless another speed is given, and holding position short of it, with a hidden wormhole's signature being the
// wormhole; a planet by entering orbit and a station by holding position near it, or a course laid in for the helm when it is in
// another system
export function approachPlace(name: string | null, speed: Speed | null, reply: string[]): void {
	const now = whereNow().system,
			system = now ? findSystem(now) : null,
			contact = system ? findContact(system.name, name) : null,
			place = name !== null && !contact ? lookUp(name) : null,
			held = helpless();
	if (held) {
		reply.push(held);
	} else if (system && contact) {
		depart({ system: system.name, planet: null, station: null, wormhole: contact.wormhole ?? null, contact: contact.wormhole ? null : contact.name }, speed ?? { impulse: 1 }, true, reply);
	} else if (system && place?.wormhole && place.system === system) {
		depart(destinationOf(place), speed ?? { impulse: 1 }, true, reply);
	} else if (place && place.system === system && (place.planet || place.station)) {
		depart(destinationOf(place), speed ?? speedFor(destinationOf(place), null), Boolean(place.station), reply);
	} else if (place) {
		helm({ ...destinationOf(place), wormhole: null }, speed, false, reply);
	} else if (name !== null) {
		reply.push(`Unable to locate ${name}.`);
	} else {
		reply.push("Please specify what to approach.");
	}
}

// whether a name is something the ship could go to: a sensor contact in the system it is in, or a place on the chart
export function findable(name: string): boolean {
	return contactHere(name) !== null || lookUp(name) !== null;
}

// a course for somewhere by name, at the speed given or as the helm chooses, engaging when told to; a sensor contact in the system
// is approached at once
export function setCourse(name: string, speed: Speed | null, engage: boolean, reply: string[]): void {
	const contact = contactHere(name),
			place = contact ? null : lookUp(name);
	if (contact) {
		approachPlace(contact.name, speed, reply);
	} else if (place) {
		helm(destinationOf(place), speed, engage, reply);
	} else {
		reply.push(`Unable to locate ${name} on the star charts.`);
	}
}

// stop the ship where it is, unless it is passing through a wormhole or drawn into one
export function allStop(reply: string[]): void {
	const held = helpless();
	if (held) {
		reply.push(held);
	} else if (ship.at.state === "underway") {
		halt();
		reply.push(`All stop. ${location()}`);
	} else {
		reply.push("We are not moving.");
	}
}

// orbiting or docking within the system is done at once, at the speed given or the helm chooses; elsewhere it lays in a course for
// the helm, engaging it when told to, docking at its station on arrival
function manoeuvre(destination: Destination, speed: Speed | null, engage: boolean, reply: string[]): void {
	if (destination.system === whereNow().system) {
		depart(destination, speedFor(destination, speed), false, reply);
	} else {
		helm(destination, speed, engage, reply, Boolean(destination.station));
	}
}

// enter orbit of a planet by name, or of the main planet of a system named or the one the ship is in
export function orbit(name: string | null, reply: string[]): void {
	const named = name ? lookUp(name) : null,
			now = whereNow().system,
			system = now ? findSystem(now) : null,
			planet = named?.planet ?? (named ? mainPlanet(named.system) : system ? mainPlanet(system) : null);
	if (name && !named) {
		reply.push(`Unable to locate ${name} on the star charts.`);
	} else if (ship.at.state === "underway" && !system && !named) {
		reply.push("Unable to comply. We are at warp.");
	} else if (!planet) {
		reply.push("There is no planet here to orbit.");
	} else {
		manoeuvre({ system: named?.system.name ?? system!.name, planet: planet.name, station: null, wormhole: null, contact: null }, null, false, reply);
	}
}

// leave orbit, staying where the ship is
export function breakOrbit(reply: string[]): void {
	const at = ship.at;
	if (at.state === "docked") {
		reply.push(`We are docked at ${at.station}.`);
	} else if (at.state === "orbit") {
		reply.push(`Breaking orbit of ${at.planet}.`);
		moveTo({ state: "holding", system: at.system, local: at.local });
	} else {
		reply.push("We are not in orbit.");
	}
}

// the station nearest the ship in the system it is in, or null when the ship is in no system or the system has none
function nearestStation(): Station | null {
	const now = whereNow(),
			system = now.system && now.local ? findSystem(now.system) : null,
			stations = [...system?.stations ?? []];
	return stations.sort((a, b) => distance(now.local!, stationSpot(system!, a)) - distance(now.local!, stationSpot(system!, b)))[0] ?? null;
}

// dock at a station by name, the first of a system named, or the nearest in the one the ship is in
export function dock(name: string | null, reply: string[]): void {
	const named = name ? lookUp(name) : null,
			now = whereNow().system,
			system = now ? findSystem(now) : null,
			station = named?.station ?? (named ? named.system.stations?.[0] : nearestStation()) ?? null;
	if (name && !named) {
		reply.push(`Unable to locate ${name} on the star charts.`);
	} else if (ship.at.state === "underway" && !system && !named) {
		reply.push("Unable to comply. We are at warp.");
	} else if (!station) {
		const base = nearestStarbase(here());
		reply.push(`There is nowhere to dock here. The nearest starbase is ${base.station!.name}, ${lightYears(distance(here(), base.system))} away.`);
	} else {
		manoeuvre({ system: named?.system.name ?? system!.name, planet: null, station: station.name, wormhole: null, contact: null }, null, false, reply);
	}
}

// release the docking clamps, gliding out clear of the front of the docking bay, facing the way it runs, unless the station named is
// not the one the ship is docked at
export function undock(name: string | null, reply: string[]): void {
	const named = name ? lookUp(name)?.station?.name : undefined,
			dock = dockedAt();
	if (!dock) {
		reply.push("We are not docked.");
	} else if (named && named !== dock.station.name) {
		reply.push(`Unable to comply. We are docked at ${dock.station.name}.`);
	} else {
		const system = dock.system.name,
				local = baySpot(dock.system, dock.station, clearing);
		reply.push(`Docking clamps released. We are clear of ${dock.station.name}.`);
		moveTo(dock.station.orbit ? { state: "orbit", system, planet: dock.station.orbit, local } : { state: "holding", system, local });
	}
}

// go through something by name: into the mouth of a wormhole, or on a course into a system; a star would destroy the ship, and a
// planet, station or sensor contact can't be passed through
export function goThrough(name: string, speed: Speed | null, engage: boolean, reply: string[]): void {
	const star = /(?:^| )(?:star|sun)$/.test(name),
			contact = contactHere(name),
			place = star || contact ? null : lookUp(name),
			solid = contact ? `the ${contact.name}` : place?.station?.name ?? place?.planet?.name ?? null;
	if (star) {
		reply.push("Unable to comply. The ship would not survive passing through the star.");
	} else if (solid) {
		reply.push(`Unable to comply. We cannot pass through ${solid}.`);
	} else if (place) {
		manoeuvre(destinationOf(place), speed, engage, reply);
	} else {
		reply.push(`Unable to locate ${name}.`);
	}
}

// why the ship can't turn where it is, or null when it can: passing through a wormhole or drawn into one, under way, or docked
function heldBy(): string | null {
	const at = ship.at;
	return helpless()
		?? (at.state === "underway" ? `Unable to comply. We are under way to ${destinationName(at.course)}.`
		: at.state === "docked" ? `Unable to comply. We are docked at ${at.station}.`
		: null);
}

// turn the ship where it is to a heading, in radians anticlockwise from east, saying what it now faces
function turn(heading: number, said: string, reply: string[]): void {
	const held = heldBy();
	if (held) {
		reply.push(held);
	} else {
		ship.heading = Math.atan2(Math.sin(heading), Math.cos(heading));
		reply.push(said);
	}
}

// the heading from a place in a system to a spot in it
function headingTo(from: Position, target: Position): number {
	return Math.atan2(target.y - from.y, target.x - from.x);
}

// the heading that brings the most of a system's planets into view at once from a place in it, other than one the ship orbits, centred
// on them, with the nearest first when there is a tie, and the planets it shows, nearest first
function planetsInView(system: System, local: Position): { heading: number; names: string[] } | null {
	const orbited = orbitedPlanet(),
			around = system.planets.filter(planet => planet.name !== orbited && distance(local, spot(system, planet.name)) > 1e-6)
		.map(planet => ({ name: planet.name, angle: headingTo(local, spot(system, planet.name)), span: distance(local, spot(system, planet.name)) }))
		.sort((a, b) => a.span - b.span);
	const windows = around.map(edge => {
		const shown = around.filter(other => shortest(other.angle - edge.angle) >= 0 && shortest(other.angle - edge.angle) <= field * 2);
		return { heading: edge.angle + Math.max(...shown.map(other => shortest(other.angle - edge.angle))) / 2, names: shown.map(other => other.name) };
	});
	return windows.reduce<{ heading: number; names: string[] } | null>((most, window) => most && most.names.length >= window.names.length ? most : window, null);
}

// turn to face something in the system the ship is in, by name: a sensor contact, its star, a planet, station or wormhole; or the
// planets, as many of them in view at once as it can
export function face(name: string, reply: string[]): void {
	const now = whereNow(),
			local = now.local!,
			system = now.system && now.local ? findSystem(now.system)! : null,
			contact = system ? findContact(system.name, name) : null,
			star = /(?:^| )(?:star|sun)$/.test(name),
			place = contact || star ? null : lookUp(name),
			planets = /^(?:all |other )?planets$/.test(name),
			shown = system && planets ? planetsInView(system, local) : null,
			target = contact?.at ?? (star ? { x: 0, y: 0 } : place && system && place.system === system ? placeSpot(place) : null),
			held = heldBy();
	if (held) {
		reply.push(held);
	} else if (!system) {
		reply.push("We are in deep space. There is nothing near enough to show.");
	} else if (shown) {
		turn(shown.heading, `On screen: ${spokenList(shown.names, "conjunction")}.`, reply);
	} else if (planets) {
		reply.push("There are no other planets in this system.");
	} else if (place && target && distance(local, target) < 1e-6) {
		reply.push(`We are in orbit of ${placeName(place)}. It is below us.`);
	} else if (target) {
		turn(headingTo(local, target), `On screen: ${contact ? `the ${contact.name}` : star ? "the star" : placeName(place!)}.`, reply);
	} else if (place) {
		reply.push(`Unable to comply. ${placeName(place)[0].toUpperCase()}${placeName(place).slice(1)} is not in this system.`);
	} else {
		reply.push(`Unable to locate ${name}.`);
	}
}

// turn the ship where it is by an angle in degrees, to port when it is above none and to starboard below, or about by half a turn
export function turnBy(degrees: number, reply: string[]): void {
	const said = Math.abs(degrees) === 180 ? "Coming about." : `Turning ${Math.abs(degrees)} degrees to ${degrees > 0 ? "port" : "starboard"}.`;
	turn(ship.heading + degrees * Math.PI / 180, said, reply);
}

// show something around the ship on the main viewer, turning the ship to bring it into view
export function show(name: string, reply: string[]): void {
	ship.viewer = true;
	broadcast({ type: "panel", panel: "viewscreen", focus: null });
	face(name, reply);
}

// the names of what lies ahead of the ship from a place in the system it is in, within the main viewer's sight, nearest first: its
// star, planets, stations, wormholes and sensor contacts
function ahead(system: System, local: Position): string[] {
	const around = [
		{ name: "the star", at: { x: 0, y: 0 } },
		...system.planets.map(planet => ({ name: planet.name, at: spot(system, planet.name) })),
		...choices(system).filter(place => !place.planet).map(place => ({ name: placeName(place), at: placeSpot(place) })),
		...contactsIn(system.name).map(contact => ({ name: `the ${contact.name}`, at: contact.at }))
	];
	return around.filter(item => distance(local, item.at) > 1e-6 && Math.abs(shortest(headingTo(local, item.at) - ship.heading)) <= field)
		.sort((a, b) => distance(local, a.at) - distance(local, b.at))
		.map(item => item.name);
}

// the ship's navigation as the language model is told it with each request: where it is and what it is doing, the course laid in
// at the helm, what is ahead on the main viewer, and what is in the system around it
export function navigationState(): string {
	const now = whereNow(),
			local = now.local!,
			orbited = orbitedPlanet(),
			system = now.system && now.local ? findSystem(now.system)! : null,
			laid = ship.at.state === "underway" ? null : laidInCourse(),
			seen = system ? ahead(system, local) : [],
			closest = system?.planets.filter(planet => !planet.moon && planet.name !== orbited).sort((a, b) => distance(local, spot(system, a.name)) - distance(local, spot(system, b.name)))[0] ?? null,
			contacts = system ? contactsIn(system.name) : [];
	return [
		location(),
		laid ? `A course is laid in for ${laid.to}, not yet engaged.` : "",
		system ? `Ahead of the ship${ship.viewer ? ", on the main viewer" : ""}: ${seen.length ? spokenList(seen, "conjunction") : "open space"}.` : "",
		closest ? `The nearest ${orbited ? "other " : ""}planet is ${closest.name}.` : "",
		contacts.length ? `Sensor contacts: ${spokenList(contacts.map(contact => contact.name), "conjunction")}.` : "",
		system ? describeSystem(system) : "",
		`Shields are ${shielded(ship) ? "raised" : "lowered"}.`
	].filter(Boolean).join(" ");
}

// what the star chart says about a place: where it is when it is part of a system, the system's description and what is in it, and
// how far it is
export function about(place: Place): string {
	const system = place.system,
			lead = place.wormhole ? `The ${place.wormhole.name} is in ${systemName(system)}. `
				: place.planet && place.planet.name !== system.name ? `${place.planet.name} is in ${systemName(system)}. `
				: place.station && place.station.name !== system.name ? `${place.station.name} is in ${systemName(system)}. `
				: "";
	return `${lead}${system.description} ${describeSystem(system)} ${howFar(place, config.ship.cruisingWarp)}`;
}

// where a place is: how far from the ship, and the system it is in when it is not the system itself, or that the ship is there
export function whereIs(place: Place): string {
	const span = distance(here(), place.system),
			name = placeName(place),
			spoken = `${name[0].toUpperCase()}${name.slice(1)}`,
			own = [place.planet, place.station, place.wormhole].every(part => !part) || name === place.system.name;
	if (span < 0.05) {
		return own ? `We are in ${name}.` : `${spoken} is in this system.`;
	} else {
		return `${spoken} is ${lightYears(span)} from our current location${own ? "" : `, in ${systemName(place.system)}`}.`;
	}
}

// where the ship is, as said
export function location(): string {
	const at = ship.at,
			rest = settled(),
			system = rest ? findSystem(rest.system)! : null,
			space = system && system.power !== "Federation" ? ` We are in ${system.power === "Neutral Zone" ? "the Neutral Zone" : `${system.power} space`}.` : "";
	if (at.state === "transit") {
		return `We are inside ${wormholeName(enteredMouth())}, bound for ${chartedName(at.transit.to)}.`;
	} else if (at.state === "underway" && at.course.warp && at.course.origin === at.course.system) {
		return `We are at warp ${at.course.warp}, en route to ${destinationName(at.course)}.`;
	} else if (at.state === "underway" && at.course.warp) {
		const left = distance(here(), findSystem(at.course.system)!);
		return `We are at warp ${at.course.warp}, en route to ${destinationName(at.course)}, ${lightYears(left)} away. Arrival in ${shipTime(journeyHours(left, at.course.warp))}.`;
	} else if (at.state === "underway" && at.course.pulled) {
		return `We are being drawn into ${destinationName(at.course)}.`;
	} else if (at.state === "underway") {
		return `We are on our way to ${destinationName(at.course)} at ${impulseName(at.course.impulse)}.`;
	} else if (at.state === "docked") {
		return `We are docked at ${at.station}${at.station === system!.name ? "" : `, in ${systemName(system!)}`}.${space}`;
	} else if (at.state === "orbit") {
		return `We are in standard orbit of ${at.planet}, in ${systemName(system!)}.${space}`;
	} else if (at.state === "edge") {
		return `We are at the edge of ${systemName(system!)}.${space}`;
	} else if (at.state === "holding") {
		return `We are in ${systemName(system!)}.${space}`;
	}
	const closest = nearest(ship.position, 1)[0];
	return `We are in deep space, ${lightYears(distance(ship.position, closest))} from ${systemName(closest)}.`;
}

// how long it would take to cover a distance
export function journey(span: number, warp: number): string {
	return `At warp ${warp}, we would arrive in ${shipTime(journeyHours(span, warp))}.`;
}

// how far a place is, and how long it would take to get there
export function howFar(place: Place, warp: number): string {
	const span = distance(here(), place.system);
	const name = placeName(place);
	return span < 0.05 ? `We are in ${systemName(place.system)}.` : `${name[0].toUpperCase()}${name.slice(1)} is ${lightYears(span)} away. ${journey(span, warp)}`;
}

schedule();
setInterval(pullIn, pullCheck);

import type { Command } from "../command.ts";
import config from "../config.ts";
import { broadcast } from "../events.ts";
import { prepare, push } from "../narrate.ts";
import { distance, edgeOf, findPlace, findSystem, nearest, nearestStarbase, placeSpot, systemName, type Place, type Position, type System } from "../starmap.ts";
import { ask, release } from "../state.ts";
import { numberWords } from "../words.ts";
import { atWarp, gatherFor, turnFor, way } from "../../shared/motion.ts";
import { impulseName, shipTime, speedName, spokenList } from "../../shared/spoken.ts";
import { impulseSpeed, inSpace, journeyHours, lightYears, warpSpeed } from "./measures.ts";
import { destinationName, here, legOf, progress, ship, type Course, type Destination, type Speed } from "./model.ts";
import { shipCommand, update } from "./view.ts";

// how far short of a planet or station the ship drops out of warp, in the system's units, or half way on a shorter warp hop
const approach = 1;

// how near a place in the system has to be for the ship to go there at full impulse when no speed is given, rather than on a warp hop,
// in the system's units
const nearby = 0.5;

// how long the computer waits to be told where to go on arriving at the edge of a system
const chooseFor = 120000;

const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

// the words for setting a course: set, plotted, charted, laid in, changed or altered, in any tense, as speech recognition hears
// "lay in a course" as "laying a course", or a heading, as in "set a heading for Vulcan"
export const courseWords = "(?:(?:set|setting|plot|plots|plotting|plotted|chart|charting|charted|lay|lays|laying|laid|change|changing|alter|altering|make|making|program|programme|enter|input)(?: in)?(?: our| us| new)? )?(?:course|heading)";

// the words for going somewhere: setting a course, or as in "take us", "head" or "go", and the words that may follow them before the
// place, as in "back to", "for" or "into orbit of"
export const goWords = `${courseWords}|lay in|plot|take us|bring us|get us|head|navigate|go|return|travel|fly|proceed`;
export const towards = "(?: back)?(?: for| to| towards| toward| into orbit of)?";

let arrival: NodeJS.Timeout | undefined;
let jumping: NodeJS.Timeout | undefined;

// wait for the ship to jump to warp, leaving its system, and to arrive, or do so now if it was due while the computer was off
function schedule(): void {
	clearTimeout(arrival);
	clearTimeout(jumping);
	if (ship.course && ship.course.jumps !== null && ship.system !== null) {
		jumping = setTimeout(jump, Math.max(0, ship.course.jumps - Date.now()));
	}
	if (ship.course) {
		arrival = setTimeout(arrive, Math.max(0, ship.course.arrives - Date.now()));
	}
}

// jump to warp, leaving the system
function jump(): void {
	ship.system = null;
	ship.local = null;
	ship.edge = false;
	broadcast({ type: "effect", sound: "warp" });
	update();
}

// where a destination lies within its system: its planet or station, or the system's star
function spotOf(destination: Destination): Position {
	const system = findSystem(destination.system)!;
	const planet = system.planets.find(item => item.name === destination.planet) ?? null;
	const station = system.stations?.find(item => item.name === destination.station) ?? null;
	return placeSpot({ system, planet, station });
}

// the point part way from one place to another
function between(from: Position, to: Position, done: number): Position {
	return { x: from.x + (to.x - from.x) * done, y: from.y + (to.y - from.y) * done };
}

// whether the ship is at warp on its course now
function warped(course: Course): boolean {
	return atWarp(legOf(course), Date.now() / 1000);
}

// where the ship is now: the system it is in and its place in it, part way along a leg within it, at impulse or on a hop at warp, or
// gathering speed to jump to warp for another system; in no system at warp between systems; or where it is at rest
function whereNow(): { system: string | null; local: Position | null } {
	const course = ship.course;
	if (course && course.origin && course.start && (course.origin === course.system || !warped(course))) {
		const origin = findSystem(course.origin)!;
		const target = findSystem(course.system)!;
		const end = inSpace({ x: target.x - origin.x, y: target.y - origin.y }, course.end);
		return { system: course.origin, local: between(course.start, end, way(legOf(course), distance(course.start, end), Date.now() / 1000)) };
	} else if (course) {
		return { system: null, local: null };
	}
	return { system: ship.system, local: ship.local };
}

// stop where the ship is: in its system, or in deep space at warp between systems
export function halt(): void {
	const now = whereNow();
	clearTimeout(arrival);
	clearTimeout(jumping);
	ship.position = here();
	ship.system = now.system;
	ship.local = now.local;
	ship.edge = false;
	ship.course = null;
}

// the direction of a course from where the ship is: within the system to the planet or station, or across the chart to another
// system, keeping the heading when the destination is where the ship is
function bearing(destination: Destination, within: Position | null): number {
	const from = within ?? here();
	const to = within ? spotOf(destination) : findSystem(destination.system)!;
	return from.x === to.x && from.y === to.y ? ship.heading : Math.atan2(to.y - from.y, to.x - from.x);
}

// where a course ends within the system it is bound for: at impulse, at the planet or station; at warp, short of it on the way in,
// or half way to it on a short hop from a place in the system, or at the edge of the system when none is named
function endOf(destination: Destination, heading: number, warp: number, hop: Position | null): Position {
	const spot = spotOf(destination);
	const short = hop ? Math.min(approach, distance(hop, spot) / 2) : approach;
	const edge = edgeOf(findSystem(destination.system)!);
	return !warp ? spot
		: destination.planet || destination.station ? { x: spot.x - Math.cos(heading) * short, y: spot.y - Math.sin(heading) * short }
		: { x: -Math.cos(heading) * edge, y: -Math.sin(heading) * edge };
}

function same(a: Destination, b: Destination): boolean {
	return a.system === b.system && a.planet === b.planet && a.station === b.station;
}

// how far a journey has come, from 0 to 1, as a new leg of it begins: none for a new journey, or as much as the leg before it covered
function doneBy(previous: Course | null): number {
	return previous ? previous.done + previous.share * progress(previous) : 0;
}

// where a journey begins, as said: the station or planet the ship is at, the system it is in, or deep space
function whereFrom(): string {
	return ship.docked ?? ship.orbit ?? (ship.system ? systemName(findSystem(ship.system)!) : "deep space");
}

// the course from where the ship is, and its heading, as the main viewer shows it: turning to face where it is going, then at impulse moving within
// the system, or at warp gathering speed and jumping to warp, unless it is at warp already, to another system or on a hop within this
// one; each leg takes as long as its distance at its speed; a new leg of the same journey, such as at a new speed or on from where it
// dropped out of warp, keeps where the journey began and how much of it is done
function plot(destination: Destination, warp: number, impulse: number, carried: Course | null): { course: Course; heading: number } {
	const now = whereNow();
	const previous = carried ?? (ship.course && same(ship.course, destination) ? ship.course : null);
	const within = now.system === destination.system ? now.local : null;
	const heading = bearing(destination, within);
	const end = endOf(destination, heading, warp, within);
	const system = findSystem(destination.system)!;
	const from = now.system && now.local ? inSpace(findSystem(now.system)!, now.local) : inSpace(here());
	const span = distance(from, inSpace(system, end));
	const left = distance(from, inSpace(system, spotOf(destination)));
	const done = doneBy(previous);
	const departs = Date.now();
	const moves = departs + turnFor(ship.heading, heading) * 1000;
	const jumps = warp && !(ship.course && warped(ship.course)) ? moves + gatherFor * 1000 : null;
	const course: Course = {
		...destination,
		leaving: previous?.leaving ?? whereFrom(),
		done,
		share: left > 0 ? (1 - done) * Math.min(1, span / left) : 1 - done,
		after: warp && (destination.planet || destination.station) ? distance(end, spotOf(destination)) / impulseSpeed(1) * 1000 : 0,
		from: here(),
		origin: now.system,
		start: now.local,
		end,
		warp,
		impulse,
		departs,
		moves,
		jumps,
		arrives: (jumps ?? moves) + span / (warp ? warpSpeed(warp) : impulseSpeed(impulse)) * 1000
	};
	return { course, heading };
}

// set the ship on its way from where it is, with what will be said on arriving voiced ahead of time
function setOff(destination: Destination, warp: number, impulse: number, carried: Course | null = null): void {
	const now = whereNow();
	const plotted = plot(destination, warp, impulse, carried);
	ship.course = plotted.course;
	ship.heading = plotted.heading;
	ship.position = ship.course.from;
	ship.local = now.local;
	ship.edge = false;
	ship.orbit = null;
	ship.docked = null;
	ship.helm = { destination: null, speed: null };
	ship.magnify = 1;
	schedule();
	prepareArrival(ship.course);
}

// the places in a system the ship can go to: its planets, then its stations
function choices(system: System): Place[] {
	return [
		...system.planets.map(planet => ({ system, planet, station: null })),
		...(system.stations ?? []).map(station => ({ system, planet: null, station }))
	];
}

function placeName(place: Place): string {
	return place.station?.name ?? place.planet?.name ?? systemName(place.system);
}

// the answer to where in a system to go, while the ship waits at its edge: one of its planets or stations by name, or by its place
// in the list, as in "Vulcan", "the second planet" or "number two", alone or as an order, such as "take us to Vulcan"
function choosing(system: System): Command {
	const options = choices(system);
	return shipCommand("helm", said => {
		const words = said.words.replace(new RegExp(`^(?:(?:${goWords})${towards}|(?:standard )?orbit(?: of| around)?|dock (?:at|with)) `), "");
		const [, ordinal = "", number = ""] = /^(?:(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?: one| planet| station| option)?|(?:planet|number|option) (\w+))$/.exec(words) ?? [];
		const place = findPlace(words);
		const index = ordinal ? ordinals.indexOf(ordinal) : number ? Number(numberWords[number] ?? number) - 1 : -1;
		const chosen = place && place.system === system && (place.planet || place.station) ? place : options[index] ?? null;
		return chosen && ship.edge && ship.system === system.name ? reply => {
			release();
			depart(destinationOf(chosen), speedFor(destinationOf(chosen), null), reply);
		} : null;
	});
}

// what the computer says at the end of a course: at warp, dropping out short of the planet or station asked for to go on to it at
// full impulse, at the edge of the system asking which when none was, or in the system when it has nowhere to go; within a system,
// in orbit of the planet or docked at the station
function arrivalSpeech(course: Course): string {
	const system = findSystem(course.system)!;
	const options = choices(system);
	const onward = destinationName(course);
	return course.warp && (course.planet || course.station) && course.origin === course.system ? `Dropping out of warp. Proceeding to ${onward} at full impulse.`
		: course.warp && (course.planet || course.station) ? `We have arrived at ${systemName(system)}. Proceeding to ${onward} at full impulse.`
		: course.warp && options.length ? `We have arrived at the edge of ${systemName(system)}. Which ${system.stations?.length ? "destination" : "planet"}? ${spokenList(options.map(placeName), "disjunction")}.`
		: course.warp ? `We have arrived at ${systemName(system)}.`
		: `We have arrived at ${onward}.${course.station ? " Docking complete." : " We are in standard orbit."}`;
}

// voice ahead of time what the computer will say at the end of a course, and at the end of the leg at impulse after it when it drops
// out of warp short of a planet or station, so it is said at once on arriving
function prepareArrival(course: Course): void {
	prepare(arrivalSpeech(course));
	if (course.warp && (course.planet || course.station)) {
		prepare(arrivalSpeech({ ...course, warp: 0 }));
	}
}

// arrive at the end of a course: at warp, short of the planet or station asked for, going straight on to it at full impulse, or at the
// edge of the system asking which when none was; within a system, in orbit of the planet or docked at the station
function arrive(): void {
	const course = ship.course!;
	const system = findSystem(course.system)!;
	const onward = { system: course.system, planet: course.planet, station: course.station };
	const options = choices(system);
	ship.course = null;
	ship.system = system.name;
	ship.position = { x: system.x, y: system.y };
	ship.edge = course.warp > 0 && !course.planet && !course.station;
	ship.local = course.end;
	if (course.warp) {
		broadcast({ type: "effect", sound: "warpExit" });
	}
	if (course.warp && (course.planet || course.station)) {
		setOff(onward, 0, 1, course);
	} else if (course.warp && options.length) {
		ask(choosing(system), chooseFor);
	} else if (!course.warp) {
		const station = system.stations?.find(item => item.name === course.station);
		ship.orbit = station ? station.orbit ?? null : course.planet;
		ship.docked = course.station;
	}
	push(arrivalSpeech(course));
	update();
}

// set off for a destination: at impulse within the system the ship is in, or on a warp hop within it, or at warp to another
export function depart(destination: Destination, speed: Speed, reply: string[]): void {
	const system = findSystem(destination.system)!;
	const leaving = [ship.docked ? "Releasing docking clamps." : "", ship.orbit && !ship.docked ? "Breaking orbit." : ""].filter(Boolean);
	const local = ship.system === destination.system;
	if (local && destination.station && destination.station === ship.docked) {
		reply.push(`We are already docked at ${ship.docked}.`);
	} else if (local && destination.planet && !destination.station && destination.planet === ship.orbit && !ship.docked && !ship.course) {
		reply.push(`We are already in orbit of ${ship.orbit}.`);
	} else if (local && !destination.planet && !destination.station) {
		reply.push(`We are already in ${systemName(system)}.`);
	} else if (local && "impulse" in speed) {
		reply.push(...leaving, `Moving to ${destinationName(destination)} at ${impulseName(speed.impulse)}.`);
		setOff(destination, 0, speed.impulse);
	} else if (local && "warp" in speed) {
		reply.push(...leaving, `Moving to ${destinationName(destination)} at warp ${speed.warp}.`);
		setOff(destination, speed.warp, 0);
	} else if ("warp" in speed) {
		const span = distance(here(), system);
		reply.push(...leaving, `Engaging at warp ${speed.warp}. Distance ${lightYears(span)}. Estimated arrival at ${destinationName(destination)} in ${shipTime(journeyHours(span, speed.warp))}.`);
		setOff(destination, speed.warp, 0);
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
	const local = destination?.system === ship.system;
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

// the course laid in at the helm, before it is engaged: where it would set off from and go to, at what speed, and how long it would
// take, in milliseconds, or null when it cannot be done at that speed, as at impulse to another system
export function laidInCourse(): { leaving: string; to: string; warp: number; impulse: number; takes: number | null } | null {
	const destination = ship.helm.destination;
	const speed = destination ? speedFor(destination, ship.helm.speed) : null;
	if (destination && speed) {
		const warp = "warp" in speed ? speed.warp : 0;
		const impulse = "impulse" in speed ? speed.impulse : 0;
		const course = warp || destination.system === ship.system ? plot(destination, warp, impulse, null).course : null;
		return { leaving: course?.leaving ?? whereFrom(), to: destinationName(destination), warp, impulse, takes: course ? course.arrives - course.departs + course.after : null };
	}
	return null;
}

// helm orders, given together or one at a time: a destination, a speed, and "engage", which sets off at the speed given, or else as
// the helm chooses; under way, a new speed alone takes effect at once on the course, from where the ship is, unless another course
// has been laid in
export function helm(destination: Destination | null, speed: Speed | null, engage: boolean, reply: string[]): void {
	if (speed && "warp" in speed && speed.warp > config.ship.maxWarp) {
		reply.push(`Unable to comply. Maximum warp is ${config.ship.maxWarp}.`);
	} else if (speed && "warp" in speed && speed.warp < 1) {
		reply.push("Unable to comply. The warp factor must be at least 1.");
	} else {
		const course = ship.course;
		const underway = course ? { system: course.system, planet: course.planet, station: course.station } : null;
		const again = !destination && !ship.helm.destination && underway !== null;
		const go = engage || (again && speed !== null);
		ship.helm = { destination: destination ?? ship.helm.destination ?? underway, speed: speed ?? ship.helm.speed };
		const set = ship.helm;
		if (go && set.destination) {
			depart(set.destination, speedFor(set.destination, set.speed), reply);
		} else if (engage) {
			reply.push(...laidIn(false, speed !== null), "Please specify a destination.");
		} else {
			reply.push(...laidIn(destination !== null, speed !== null));
		}
	}
}

// a place asked for by name, or the nearest starbase
export function lookUp(name: string): Place | null {
	return /^(?:nearest |closest )?star ?base$/.test(name) ? nearestStarbase(here()) : findPlace(name);
}

export function destinationOf(place: Place): Destination {
	return { system: place.system.name, planet: place.planet?.name ?? null, station: place.station?.name ?? null };
}

// where the ship is, as said
export function location(): string {
	const course = ship.course;
	const system = ship.system ? findSystem(ship.system) : null;
	const space = system && system.power !== "Federation" ? ` We are in ${system.power === "Neutral Zone" ? "the Neutral Zone" : `${system.power} space`}.` : "";
	if (course && course.warp && course.origin === course.system) {
		return `We are at warp ${course.warp}, en route to ${destinationName(course)}.`;
	} else if (course && course.warp) {
		const left = distance(here(), findSystem(course.system)!);
		return `We are at warp ${course.warp}, en route to ${destinationName(course)}, ${lightYears(left)} away. Arrival in ${shipTime(journeyHours(left, course.warp))}.`;
	} else if (course) {
		return `We are on our way to ${destinationName(course)} at ${impulseName(course.impulse)}.`;
	} else if (system && ship.docked) {
		return `We are docked at ${ship.docked}${ship.docked === system.name ? "" : `, in ${systemName(system)}`}.${space}`;
	} else if (system && ship.orbit) {
		return `We are in standard orbit of ${ship.orbit}, in ${systemName(system)}.${space}`;
	} else if (system && ship.edge) {
		return `We are at the edge of ${systemName(system)}.${space}`;
	} else if (system) {
		return `We are in ${systemName(system)}.${space}`;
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

import { acting, command, replies, type Act, type Command, type Handler, type Heard, type Needs, type Said } from "../command.ts";
import config from "../config.ts";
import { broadcast, onConnect } from "../events.ts";
import { bayHeading, beaconsIn, findSystem, spot, stationLook, stationSpot, wormholeLook, wormholeSpot } from "../starmap.ts";
import type { Layout, ShipView } from "../../shared/view.ts";
import { contactsIn } from "./contacts.ts";
import { allParts, partName, shielded } from "./damage.ts";
import { inSpace, warpSpeed } from "./measures.ts";
import { currentCourse, currentTransit, destinationName, dockedStation, drawnIn, here, orbitedPlanet, repairing, save, ship, weaponsReady } from "./model.ts";
import { laidInCourse, whereNow } from "./navigation.ts";

// a mission's scene on the viewer, over the ship's own view, such as a warning beacon
let missionScene: string | null = null;

// the layout of a system in space, with every wormhole by its look, as each is there to be seen even while the chart hides it, and
// what the sensors have found that is not a wormhole's signature, a vessel or a phenomenon, as those are drawn as themselves
function layout(name: string): Layout {
	const system = findSystem(name)!;
	return {
		name,
		star: system.star,
		...inSpace(system),
		planets: system.planets.map(planet => ({ name: planet.name, class: planet.class, look: planet.look ?? planet.class, moon: Boolean(planet.moon), assimilated: Boolean(planet.assimilated), ...inSpace(system, spot(system, planet.name)) })),
		stations: (system.stations ?? []).map(station => ({ name: station.name, look: stationLook(station), bay: bayHeading(station), ...inSpace(system, stationSpot(system, station)) })),
		wormholes: (system.wormholes ?? []).map(wormhole => ({ name: wormhole.name, look: wormholeLook(wormhole), ...inSpace(system, wormholeSpot(system, wormhole)) })),
		contacts: contactsIn(name).filter(contact => !contact.wormhole && !contact.vessel && !contact.phenomenon).map(contact => ({ name: contact.name, ...inSpace(system, contact.at) })),
		beacons: beaconsIn(system).map(at => inSpace(system, at))
	};
}

// the ship as the browser shows it, with the system it is in, has left, is bound for or will emerge in from a wormhole, in no system once
// it has jumped to warp, and where it is in its system, from where its leg began while it is under way
function view(): ShipView {
	const course = currentCourse(),
			transit = currentTransit(),
			far = transit ? findSystem(transit.to)! : null,
			now = Date.now(),
			jumped = course !== null && course.jumps !== null && course.jumps <= now,
			system = jumped ? null : whereNow().system,
			local = course ? course.start : whereNow().local;
	return {
		name: config.ship.name,
		system,
		transit: transit && far ? {
			id: transit.enters,
			wormhole: transit.wormhole,
			start: inSpace(far, transit.start),
			mouth: inSpace(far, transit.mouth),
			end: inSpace(far, transit.end),
			warp: transit.warp,
			departs: transit.enters - now,
			moves: transit.enters - now,
			jumps: null,
			arrives: transit.emerges - now,
			drawn: false,
			initial: 0,
			clears: 0,
			berths: 0
		} : null,
		position: here(),
		edge: ship.at.state === "edge",
		orbit: orbitedPlanet(),
		docked: dockedStation(),
		heading: ship.heading,
		at: system && local ? inSpace(findSystem(system)!, local) : inSpace(here()),
		systems: [...new Set([system, course?.origin, course?.system, transit?.to].flatMap(name => name ? [name] : []))].map(layout),
		speeds: { light: warpSpeed(1), top: warpSpeed(config.ship.maxWarp) },
		day: config.ship.secondsPerDay,
		course: course ? {
			id: course.departs,
			to: destinationName(course),
			leaving: course.leaving,
			done: course.done,
			share: course.share,
			after: course.after,
			system: course.system,
			planet: course.planet,
			station: course.station,
			wormhole: course.wormhole,
			contact: course.contact,
			short: course.short,
			from: course.from,
			target: findSystem(course.system)!,
			start: course.origin && course.start ? inSpace(findSystem(course.origin)!, course.start) : inSpace(course.from),
			end: inSpace(findSystem(course.system)!, course.end),
			warp: course.warp,
			impulse: course.impulse,
			departs: course.departs - now,
			moves: course.moves - now,
			jumps: course.jumps === null ? null : course.jumps - now,
			arrives: course.arrives - now,
			drawn: drawnIn(course),
			initial: course.initial,
			clears: course.clears,
			berths: course.berths
		} : null,
		laidIn: laidInCourse(),
		shields: shielded(ship),
		charge: ship.charge / config.ship.shieldCapacity * 100,
		hull: ship.hull,
		plating: ship.plating,
		breaches: ship.breaches,
		parts: allParts.map(part => ({ part, name: partName(part), status: !ship.offline.includes(part) ? "online" : repairing() && ship.offline[0] === part ? "repairing" : "offline" })),
		integrity: ship.integrity,
		struck: ship.struck,
		repairing: repairing(),
		weapons: weaponsReady(),
		screen: { scene: missionScene, magnify: ship.magnify, on: ship.viewer },
		lost: ship.lost
	};
}

// save the ship and send it to the browser
export function update(): void {
	save();
	broadcast({ type: "ship", ship: view() });
}

// a command that changes the ship, which is saved and shown once it is carried out
export function shipCommand(name: string, match: (said: Said) => Act | null): Command {
	return command(name, said => {
		const act = match(said);
		return act && (async reply => {
			await act(reply);
			update();
		});
	});
}

// recognised commands that change the ship, by name, each saved and shown once it is carried out
export function shipReplies(acts: Record<string, ((heard: Heard) => Act) | Needs>): Record<string, Handler> {
	return replies(Object.fromEntries(Object.entries(acts).map(([name, given]) => [name, (heard: Heard): Act => reply => Promise.resolve(acting(name, given)(heard)(reply)).then(update)])));
}

// a mission's scene on the viewer, such as "beacon", or none with null, at normal magnification
export function setMissionScene(scene: string | null): void {
	missionScene = scene;
	ship.magnify = 1;
	update();
}

export function setViewer(on: boolean): void {
	ship.viewer = on;
	update();
}

onConnect(send => send({ type: "ship", ship: view() }));

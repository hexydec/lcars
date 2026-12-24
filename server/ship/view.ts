import { command, type Act, type Command, type Said } from "../command.ts";
import config from "../config.ts";
import { broadcast, onConnect } from "../events.ts";
import { bayHeading, findSystem, spot, stationLook, stationSpot, wormholeSpot, wormholesOf } from "../starmap.ts";
import type { Layout, ShipView } from "../../shared/view.ts";
import { contactsIn } from "./contacts.ts";
import { inSpace, warpSpeed } from "./measures.ts";
import { destinationName, drawnIn, here, save, ship, weaponsReady } from "./model.ts";
import { laidInCourse } from "./navigation.ts";

// a mission's scene on the viewer, over the ship's own view, such as an ion storm
let missionScene: string | null = null;

// the layout of a system in space, with the wormholes on the chart and the one the ship is bound for, even while the chart hides it,
// as when one draws the ship in
function layout(name: string): Layout {
	const system = findSystem(name)!,
			shown = (system.wormholes ?? []).filter(wormhole => wormholesOf(system).includes(wormhole)
				|| (ship.course?.system === name && ship.course.wormhole === wormhole.name));
	return {
		name,
		star: system.star,
		...inSpace(system),
		planets: system.planets.map(planet => ({ name: planet.name, class: planet.class, moon: Boolean(planet.moon), assimilated: Boolean(planet.assimilated), ...inSpace(system, spot(system, planet.name)) })),
		stations: (system.stations ?? []).map(station => ({ name: station.name, look: stationLook(station), bay: bayHeading(station), ...inSpace(system, stationSpot(system, station)) })),
		wormholes: shown.map(wormhole => ({ name: wormhole.name, ...inSpace(system, wormholeSpot(system, wormhole)) })),
		contacts: contactsIn(name).map(contact => ({ name: contact.name, ...inSpace(system, contact.at) }))
	};
}

// the ship as the browser shows it, with the system it is in, has left, is bound for or will emerge in from a wormhole
function view(): ShipView {
	const course = ship.course;
	const transit = ship.transit;
	const far = transit ? findSystem(transit.to)! : null;
	const now = Date.now();
	return {
		name: config.ship.name,
		system: ship.system,
		transit: transit && far ? {
			id: transit.enters,
			wormhole: transit.wormhole,
			start: inSpace(far, transit.start),
			mouth: inSpace(far, transit.mouth),
			end: inSpace(far, transit.end),
			warp: transit.warp,
			departs: transit.enters - now,
			moves: transit.enters - now,
			jumps: transit.enters - now,
			arrives: transit.emerges - now,
			drawn: false,
			initial: 0,
			clears: 0,
			berths: 0
		} : null,
		position: here(),
		edge: ship.edge,
		orbit: ship.orbit,
		docked: ship.docked,
		heading: ship.heading,
		at: ship.system && ship.local ? inSpace(findSystem(ship.system)!, ship.local) : inSpace(here()),
		systems: [...new Set([ship.system, course?.origin, course?.system, transit?.to].flatMap(name => name ? [name] : []))].map(layout),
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
		shields: ship.shields,
		hull: ship.hull,
		breaches: ship.breaches,
		repairing: ship.repairing,
		weapons: weaponsReady(),
		screen: { scene: missionScene, magnify: ship.magnify, on: ship.viewer }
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

// a mission's scene on the viewer, such as "borg-ship+beacon", or none with null, at normal magnification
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

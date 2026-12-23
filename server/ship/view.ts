import { command, type Act, type Command, type Said } from "../command.ts";
import config from "../config.ts";
import { broadcast, onConnect } from "../events.ts";
import { findSystem, spot, stationSpot } from "../starmap.ts";
import type { Layout, ShipView } from "../../shared/view.ts";
import { inSpace, warpSpeed } from "./measures.ts";
import { destinationName, here, save, ship, weaponsReady } from "./model.ts";
import { laidInCourse } from "./navigation.ts";

// a mission's own scene on the viewer in place of the ship's, such as a wormhole
let missionScene: string | null = null;

// the layout of a system in space
function layout(name: string): Layout {
	const system = findSystem(name)!;
	return {
		name,
		star: system.star,
		...inSpace(system),
		planets: system.planets.map(planet => ({ name: planet.name, class: planet.class, moon: Boolean(planet.moon), ...inSpace(system, spot(system, planet.name)) })),
		stations: (system.stations ?? []).map(station => ({ name: station.name, ...inSpace(system, stationSpot(system, station)) }))
	};
}

function view(): ShipView {
	const course = ship.course;
	const now = Date.now();
	return {
		system: ship.system,
		position: here(),
		edge: ship.edge,
		orbit: ship.orbit,
		docked: ship.docked,
		heading: ship.heading,
		at: ship.system && ship.local ? inSpace(findSystem(ship.system)!, ship.local) : inSpace(here()),
		systems: [...new Set([ship.system, course?.origin, course?.system].flatMap(name => name ? [name] : []))].map(layout),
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
			from: course.from,
			target: findSystem(course.system)!,
			start: course.origin && course.start ? inSpace(findSystem(course.origin)!, course.start) : inSpace(course.from),
			end: inSpace(findSystem(course.system)!, course.end),
			warp: course.warp,
			impulse: course.impulse,
			departs: course.departs - now,
			moves: course.moves - now,
			jumps: course.jumps === null ? null : course.jumps - now,
			arrives: course.arrives - now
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

// a mission's scene on the viewer, such as "stars+wormhole", or the ship's own again with null, at normal magnification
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

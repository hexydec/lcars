import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import config from "../config.ts";
import { bayHeading, baySpot, edgeOf, findPlace, findSystem, placeSpot, systemName, wormholeName, type Position, type Station, type System } from "../starmap.ts";
import { berthAt } from "../../shared/dock.ts";
import { working, type Craft, type Part } from "./damage.ts";
import { along, type Leg } from "../../shared/motion.ts";

// where the ship is bound: a system, and the planet to orbit, the station to dock at, the wormhole to enter on arrival, or the sensor
// contact to approach
export type Destination = { system: string; planet: string | null; station: string | null; wormhole: string | null; contact: string | null };

// how fast the ship goes: a warp factor between systems, or a fraction of full impulse within one
export type Speed = { warp: number } | { impulse: number };

// a leg of a journey under way, at a warp factor to another system or on a hop within one, or within a system at a fraction of full
// impulse when the warp factor is 0: where the journey began, as said, how much of it was done when the leg began and how much the
// leg covers, from 0 to 1, how long the rest of the journey takes after it, in milliseconds, where on the chart the leg set off from,
// the system it set off from and its place in it, if any, and where in the system it is bound for it ends, at the planet or station
// at impulse, or where it drops out of warp, whether it stops short of where it is bound, approaching it rather than arriving, and
// whether a wormhole's pull is drawing the ship in, which the helm can't stop; it is timed, as the main viewer shows it, in
// milliseconds, by when it was set and the ship begins to turn to its heading, when it begins to move, when it jumps to warp, unless it
// is at warp already, and when it arrives, and it begins at a speed, in shares of the leg each second, when the ship was moving; it
// spends time clearing a docking bay as it begins, when the ship was docked, and gliding into one as it ends docking, in milliseconds
export type Course = Destination & {
	short: boolean;
	pulled: boolean;
	leaving: string;
	done: number;
	share: number;
	after: number;
	from: Position;
	origin: string | null;
	start: Position | null;
	end: Position;
	warp: number;
	impulse: number;
	departs: number;
	moves: number;
	jumps: number | null;
	arrives: number;
	initial: number;
	clears: number;
	berths: number;
};

// the ship: where it is, or where it is going, and its systems; it is in no system at warp or in deep space,
// and at the edge of a system when it has dropped out of warp there with nowhere in it to go; its heading is the direction of its
// last course, in radians anticlockwise from east on the chart, or within a system, and in a system it is at a place within it,
// in the system's own units from its star; passing through a wormhole, it is in no system, bound for the system the wormhole's other
// mouth is in, at warp from a point behind that mouth, through it, to where it drops out just past it, in that system's units, from
// when it enters to when it emerges, in milliseconds; the helm holds the course and speed laid in, and whether a station laid in is to
// be docked at, rather than held near; its shields, hull, plating, breaches, parts knocked out and structural integrity field are a
// craft's, as any hit changes them; once it is lost, destroyed or captured, it stays lost until a new ship is commissioned
export type Ship = Craft & {
	system: string | null;
	transit: { wormhole: string; to: string; start: Position; mouth: Position; end: Position; warp: number; enters: number; emerges: number } | null;
	position: Position;
	local: Position | null;
	edge: boolean;
	heading: number;
	orbit: string | null;
	docked: string | null;
	helm: { destination: Destination | null; speed: Speed | null; dock: boolean };
	course: Course | null;
	repairing: boolean;
	viewer: boolean;
	magnify: number;
	lost: Loss | null;
};

// how the ship can be lost: destroyed, or captured by those who board it
export type Loss = "destroyed" | "captured";

const file = path.resolve(import.meta.dirname, "..", "..", config.ship.file);

// where a ship docked at a station lies and faces: in the berth of its docking bay, facing along it
export function berth(system: System, station: Station): { local: Position; heading: number } {
	return { local: baySpot(system, station, berthAt), heading: bayHeading(station) };
}

// a new ship, docked where the config says, or in orbit there
export function launch(): Ship {
	const place = findPlace(config.ship.start)!;
	return {
		system: place.system.name,
		transit: null,
		position: { x: place.system.x, y: place.system.y },
		local: placeSpot(place),
		edge: false,
		heading: 0,
		...place.station ? berth(place.system, place.station) : {},
		orbit: place.station?.orbit ?? place.planet?.name ?? null,
		docked: place.station?.name ?? null,
		helm: { destination: null, speed: null, dock: false },
		course: null,
		shields: false,
		charge: config.ship.shieldCapacity,
		hull: 100,
		plating: 100,
		breaches: [],
		offline: [],
		integrity: false,
		struck: 0,
		repairing: false,
		viewer: true,
		magnify: 1,
		lost: null
	};
}

// where a ship saved before ships had a place within their system is: at the edge it came in at, behind the star on its heading,
// or at the station it is docked at or the planet it orbits
function placed(saved: Partial<Ship>): Position | null {
	const system = saved.system ? findSystem(saved.system) : null;
	const heading = saved.heading ?? 0;
	if (system && saved.edge) {
		return { x: -Math.cos(heading) * edgeOf(system), y: -Math.sin(heading) * edgeOf(system) };
	} else if (system) {
		return placeSpot({ system, planet: system.planets.find(planet => planet.name === saved.orbit) ?? null, station: system.stations?.find(station => station.name === saved.docked) ?? null, wormhole: null });
	}
	return null;
}

// the saved ship, over a new one so anything the file lacks takes its starting value, with the main viewer on as the computer
// starts, its place in its system worked out when the file is from before ships had one, and in the berth of the station it is
// docked at, facing along the bay
const saved: Partial<Ship> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {},
		dockedAt = saved.system && saved.docked ? findSystem(saved.system)?.stations?.find(station => station.name === saved.docked) : undefined;
export const ship: Ship = {
	...launch(),
	...saved,
	viewer: true,
	...existsSync(file) && !("local" in saved) ? { local: placed(saved) } : {},
	...dockedAt ? berth(findSystem(saved.system!)!, dockedAt) : {}
};
let saving = Promise.resolve();

export function save(): void {
	const json = JSON.stringify(ship, null, "\t");
	saving = saving.then(async () => {
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, json);
	}).catch((error: Error) => console.error(`Unable to save the ship: ${error.message}`));
}

// whether a course ends being drawn into a wormhole's mouth: one at impulse into it, rather than approaching it
export function drawnIn(course: { wormhole: string | null; warp: number; short: boolean }): boolean {
	return course.wormhole !== null && !course.warp && !course.short;
}

// a course's times in seconds
export function legOf(course: Course): Leg {
	return { warp: course.warp, departs: course.departs / 1000, moves: course.moves / 1000, jumps: course.jumps === null ? null : course.jumps / 1000, arrives: course.arrives / 1000, drawn: drawnIn(course), initial: course.initial, clears: course.clears / 1000, berths: course.berths / 1000 };
}

// how far along its course the ship is now, from 0 to 1, as the main viewer shows it
export function progress(course: Course): number {
	return along(legOf(course), Date.now() / 1000);
}

// where the ship is now, part way along its course at warp
export function here(): Position {
	const course = ship.course;
	if (course && course.warp) {
		const target = findSystem(course.system)!;
		const done = progress(course);
		return { x: course.from.x + (target.x - course.from.x) * done, y: course.from.y + (target.y - course.from.y) * done };
	}
	return ship.position;
}

// whether a part of the ship is working
export function online(part: Part): boolean {
	return working(ship, part);
}

// the weapons are ready unless a hit has knocked them out or the hull is too badly damaged
export function weaponsReady(): boolean {
	return online("weapons") && ship.hull >= config.ship.weaponsMinimum;
}

// a destination as said: the contact, the wormhole, the station, the planet, or the system
export function destinationName(destination: Destination): string {
	const system = findSystem(destination.system)!;
	return destination.contact ? `the ${destination.contact}`
		: destination.wormhole ? wormholeName(system.wormholes!.find(wormhole => wormhole.name === destination.wormhole)!)
		: destination.station ?? destination.planet ?? systemName(system);
}

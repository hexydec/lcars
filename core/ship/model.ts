import config from "../config.ts";
import { bayHeading, baySpot, findPlace, findSystem, placeSpot, systemName, wormholeName, type Position, type Station, type System } from "../starmap.ts";
import { berthAt } from "../../shared/dock.ts";
import { working, type Craft, type Part } from "./damage.ts";
import { store, stored } from "../store.ts";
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

// a passage through a wormhole: bound for the system its other mouth is in, at warp from a point behind that mouth, through it, to where
// the ship drops out just past it, in that system's units, from when it enters to when it emerges, in milliseconds
export type Transit = { wormhole: string; to: string; start: Position; mouth: Position; end: Position; warp: number; enters: number; emerges: number };

// where the ship is: docked at a station, in orbit of a planet, holding position, or at the edge of a system it dropped out of warp at,
// each at a place in the system, in its own units from its star; under way on a course, passing through a wormhole, or at rest in deep
// space
export type At =
	| { state: "docked"; system: string; station: string; local: Position }
	| { state: "orbit"; system: string; planet: string; local: Position }
	| { state: "holding"; system: string; local: Position }
	| { state: "edge"; system: string; local: Position }
	| { state: "underway"; course: Course }
	| { state: "transit"; transit: Transit }
	| { state: "space" };

// repairs to the ship: none, its own crews at work, or a starbase's while it is docked there, with how many seconds they have spent on
// the part knocked out they are bringing back
export type Repairs = { state: "none" } | { state: "crews"; restoring: number } | { state: "starbase"; restoring: number };

// the ship: where it is, its place on the chart, and its systems; its heading is the direction of its last course, in radians
// anticlockwise from east on the chart, or within a system; the helm holds the course and speed laid in, and whether a station laid in
// is to be docked at, rather than held near; its shields, hull, plating, breaches, parts knocked out and structural integrity field are
// a craft's, as any hit changes them; once it is lost, destroyed or captured, it stays lost until a new ship is commissioned
export type Ship = Craft & {
	at: At;
	position: Position;
	heading: number;
	helm: { destination: Destination | null; speed: Speed | null; dock: boolean };
	repairs: Repairs;
	viewer: boolean;
	magnify: number;
	lost: Loss | null;
};

// how the ship can be lost: destroyed, or captured by those who board it
export type Loss = "destroyed" | "captured";

// where a ship docked at a station lies and faces: in the berth of its docking bay, facing along it
export function berth(system: System, station: Station): { local: Position; heading: number } {
	return { local: baySpot(system, station, berthAt), heading: bayHeading(station) };
}

// a new ship, docked where the config says, or in orbit there, or holding position in its system
export function launch(): Ship {
	const place = findPlace(config.ship.start)!,
			system = place.system.name,
			docking = place.station ? berth(place.system, place.station) : null;
	return {
		at: place.station ? { state: "docked", system, station: place.station.name, local: docking!.local }
			: place.planet ? { state: "orbit", system, planet: place.planet.name, local: placeSpot(place) }
			: { state: "holding", system, local: placeSpot(place) },
		position: { x: place.system.x, y: place.system.y },
		heading: docking?.heading ?? 0,
		helm: { destination: null, speed: null, dock: false },
		shields: false,
		charge: config.ship.shieldCapacity,
		hull: 100,
		plating: 100,
		breaches: [],
		offline: [],
		integrity: false,
		struck: 0,
		repairs: { state: "none" },
		viewer: true,
		magnify: 1,
		lost: null
	};
}

// the saved ship over a new one, so anything the file lacks takes its starting value, or a new ship when the file is from before ships
// kept where they are as one state; with the main viewer on as the computer starts, and in the berth of the station it is docked at,
// facing along the bay
const saved: Partial<Ship> = stored("ship", {}),
		kept: Partial<Ship> = saved.at ? saved : {},
		dockedAt = kept.at?.state === "docked" ? { system: findSystem(kept.at.system)!, station: kept.at.station } : null,
		station = dockedAt?.system.stations?.find(item => item.name === dockedAt.station),
		docking = dockedAt && station ? berth(dockedAt.system, station) : null;
export const ship: Ship = {
	...launch(),
	...kept,
	viewer: true,
	...dockedAt && docking ? { at: { state: "docked", system: dockedAt.system.name, station: dockedAt.station, local: docking.local }, heading: docking.heading } : {}
};
export function save(): void {
	store("ship", ship);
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

// the course the ship is on, or null when it is not under way
export function currentCourse(): Course | null {
	return ship.at.state === "underway" ? ship.at.course : null;
}

// the wormhole the ship is passing through, or null
export function currentTransit(): Transit | null {
	return ship.at.state === "transit" ? ship.at.transit : null;
}

// the station the ship is docked at, or null
export function dockedStation(): string | null {
	return ship.at.state === "docked" ? ship.at.station : null;
}

// the planet the ship orbits: the one it is in orbit of, or the one the station it is docked at orbits, or null
export function orbitedPlanet(): string | null {
	const at = ship.at;
	return at.state === "orbit" ? at.planet
		: at.state === "docked" ? findSystem(at.system)?.stations?.find(item => item.name === at.station)?.orbit ?? null
		: null;
}

// the system the ship is at rest in and its place there, docked, in orbit, holding position or at the edge, or null
export function settled(): { system: string; local: Position } | null {
	const at = ship.at;
	return at.state === "docked" || at.state === "orbit" || at.state === "holding" || at.state === "edge" ? { system: at.system, local: at.local } : null;
}

// where the ship is now, part way along its course at warp
export function here(): Position {
	const course = currentCourse();
	if (course && course.warp) {
		const target = findSystem(course.system)!;
		const done = progress(course);
		return { x: course.from.x + (target.x - course.from.x) * done, y: course.from.y + (target.y - course.from.y) * done };
	}
	return ship.position;
}

// whether repairs are going on now, rather than waiting for the breaches to be sealed
export function repairing(): boolean {
	return ship.repairs.state !== "none" && !ship.breaches.length;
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

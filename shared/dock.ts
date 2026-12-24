// where a station's docking bay lies, the same on the computer core and the main viewer: beside the station, running along the way it
// faces, with the berth a docked ship lies in, where a ship lines up behind the bay to dock, and where it comes to rest clear of the
// bay's front once it leaves

import type { Position } from "./view.ts";

// how far the middle of a bay lies behind its station and to its left, along the way the bay runs, so a ship docked in it sees the
// station ahead and to the right, in a system's units
export const bayBack = 0.05;
export const bayAside = 0.02;

// how far along a bay from its middle a docked ship lies, a ship lines up behind it to glide in, and a ship comes to rest clear of
// its front once it leaves, in a system's units
export const berthAt = -0.002;
export const lineUp = -0.04;
export const clearing = 0.09;

// a point on the line down the middle of a station's docking bay, a distance along it from the bay's middle, from where the station
// lies and the way its bay runs, in radians anticlockwise from east
export function inBay(station: Position, bay: number, along: number): Position {
	const ahead = { x: Math.cos(bay), y: Math.sin(bay) },
			right = { x: Math.sin(bay), y: -Math.cos(bay) };
	return { x: station.x - ahead.x * (bayBack - along) - right.x * bayAside, y: station.y - ahead.y * (bayBack - along) - right.y * bayAside };
}

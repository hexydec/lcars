// what the browser is sent about the ship, the same on the computer core and on screen

export type Position = { x: number; y: number };

// what the main viewer shows: a mission's scene, its layers such as "stars+planet", or the ship's own view when that is null,
// its magnification, and whether it is on
export type Screen = { scene: string | null; magnify: number; on: boolean };

// a system as the main viewer flies through it: its name, the colour of its star, and where its star, planets, moons and stations
// lie in space
export type Layout = {
	name: string;
	star: string;
	x: number;
	y: number;
	planets: { name: string; class: string; moon: boolean; x: number; y: number }[];
	stations: { name: string; x: number; y: number }[];
};

// the ship: the system it is in, if any, where it is on the chart, its heading in radians anticlockwise from east, where it is in
// space, the systems the main viewer flies through, the one it is in, set off from and is bound for, how fast it goes at warp 1 and at
// its highest warp factor, in units of space each second, and how many real seconds make a day of ship time; its course: when it was
// set, telling one leg from the next, the planet or station it is bound for, where the journey began, as said, how much of it was done
// when the leg began and how much the leg covers, from 0 to 1, and how long the rest of the journey takes after the leg, in
// milliseconds, where on the chart the leg runs from and to, where in space it starts and ends, its speed, and when the ship sets off,
// begins to move, jumps to warp, unless it is at warp already, and arrives, in milliseconds from now; the course laid in at the helm,
// waiting to be engaged: where it would set off from and go to, at what speed, and how long it would take, in milliseconds, unless it
// cannot be done at that speed; its systems, and what the main viewer shows
export type ShipView = {
	system: string | null;
	position: Position;
	edge: boolean;
	orbit: string | null;
	docked: string | null;
	heading: number;
	at: Position;
	systems: Layout[];
	speeds: { light: number; top: number };
	day: number;
	course: {
		id: number;
		to: string;
		leaving: string;
		done: number;
		share: number;
		after: number;
		system: string;
		planet: string | null;
		station: string | null;
		from: Position;
		target: Position;
		start: Position;
		end: Position;
		warp: number;
		impulse: number;
		departs: number;
		moves: number;
		jumps: number | null;
		arrives: number;
	} | null;
	laidIn: { leaving: string; to: string; warp: number; impulse: number; takes: number | null } | null;
	shields: boolean;
	hull: number;
	breaches: number[];
	repairing: boolean;
	weapons: boolean;
	screen: Screen;
};

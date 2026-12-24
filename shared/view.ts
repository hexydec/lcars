// what the browser is sent about the ship, the same on the computer core and on screen

export type Position = { x: number; y: number };

// what the main viewer shows over the ship's own view: a mission's scene, its layers such as "borg-ship+beacon", or none when that
// is null, its magnification, and whether it is on
export type Screen = { scene: string | null; magnify: number; on: boolean };

// a system as the main viewer flies through it: its name, the colour of its star, and where its star, planets, moons, stations,
// wormholes and the sensor contacts in it lie in space, with each planet's class and whether it is a moon or assimilated, and how each
// station looks and the way its docking bay runs
export type Layout = {
	name: string;
	star: string;
	x: number;
	y: number;
	planets: { name: string; class: string; moon: boolean; assimilated: boolean; x: number; y: number }[];
	stations: { name: string; look: string; bay: number; x: number; y: number }[];
	wormholes: { name: string; x: number; y: number }[];
	contacts: { name: string; x: number; y: number }[];
};

// the ship: its name, the system it is in, if any, its passage through a wormhole, if it is in one: when it entered, telling one from
// the next, the wormhole, where in space it runs from, behind the far mouth, through the mouth, where the conduit ends, to where it
// drops out of warp past it, its warp factor,
// and when it enters and jumps to warp, and emerges, in milliseconds from now; where it is on the chart, its heading in radians
// anticlockwise from east, where it is in space, the systems the main viewer flies through, the one it is in, set off from, is bound
// for or will emerge in, how fast it goes at warp 1 and at
// its highest warp factor, in units of space each second, and how many real seconds make a day of ship time; its course: when it was
// set, telling one leg from the next, the planet, station, wormhole or contact it is bound for, and whether it stops short of it, where the journey began, as said, how much of it was done
// when the leg began and how much the leg covers, from 0 to 1, and how long the rest of the journey takes after the leg, in
// milliseconds, where on the chart the leg runs from and to, where in space it starts and ends, its speed, and when the ship sets off,
// begins to move, jumps to warp, unless it is at warp already, and arrives, in milliseconds from now, and how fast it is going as it
// begins, in shares of the leg each second, and how long it spends clearing a docking bay and gliding into one, in milliseconds; the
// course laid in at the helm,
// waiting to be engaged: where it would set off from and go to, at what speed, and how long it would take, in milliseconds, unless it
// cannot be done at that speed; its systems, and what the main viewer shows
export type ShipView = {
	name: string;
	system: string | null;
	transit: { id: number; wormhole: string; start: Position; mouth: Position; end: Position; warp: number; departs: number; moves: number; jumps: number; arrives: number; drawn: boolean; initial: number; clears: number; berths: number } | null;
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
		wormhole: string | null;
		contact: string | null;
		short: boolean;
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
		drawn: boolean;
		initial: number;
		clears: number;
		berths: number;
	} | null;
	laidIn: { leaving: string; to: string; warp: number; impulse: number; takes: number | null } | null;
	shields: boolean;
	hull: number;
	breaches: number[];
	repairing: boolean;
	weapons: boolean;
	screen: Screen;
};

import { atWarp, drawnFrom, shortest, through, timed, turnFor, warpingOn, way, type Leg } from "../shared/motion.ts";
import type { Layout, Ship } from "./api.ts";
import type { Pose } from "./bodies.ts";

// the ship's own view on the main viewer: a camera moving through space as the ship does, to the times the computer core gives, at
// its real speed, slowly at impulse and fast at warp; every star, planet and station of the systems it is in, has left and is bound
// for is where it really lies, drawn at the size it really appears, so each comes into view when the ship is near enough to see it,
// and grows or shrinks as the ship nears or leaves it, however fast it goes

// a point in space, in a system's units: east and north of Sol's star, with each system placed by where it lies on the chart, and the
// height above the plane planets lie in
type Point = { x: number; y: number; h: number };

// where the camera is, and the way it faces in radians anticlockwise from east
type Camera = Point & { yaw: number };

// a star, planet, station, wormhole or sensor contact: what it is, how it looks, its name, where it lies, and its radius, or a
// station's size
type Body = { kind: "star" | "planet" | "station" | "wormhole" | "contact"; look: string; name: string; x: number; y: number; r: number };

// how the camera moves: from where it was, turning to a heading between two times, and moving to where it is going along a leg, on
// the clock the frames are drawn by, as the ship does, or gliding there at impulse when it comes to rest somewhere new
type Plan = { from: Camera; to: Camera; turn: [number, number]; leg: Leg };

// a body as the camera sees it this frame: what it is, its name, and where it is drawn
export type Sight = { kind: Body["kind"]; look: string; name: string; pose: Pose };

// what the ship's view shows this frame: the way the camera faces, what it sees from far to near, the subject magnification brings to
// the middle, how fast the stars stream past, only at warp, how bright the flash of the jump to warp is, and, inside a wormhole, how far
// ahead its conduit ends at the far mouth, as far off as the stars are, or null outside one
export type Frame = { yaw: number; sights: Sight[]; focus: { x: number; y: number }; pace: number; flash: number; shake: number; conduit: number | null };

// how far across the view, as a share of its smaller side, something appears one unit to the side at one unit ahead
const focal = 1;

// the smallest a star, planet or station is drawn, as a share of the view's smaller side
const smallest = 0.0005;

// how long the camera glides to a new place, or settles where a journey ended, and the jump's flash rises and fades, in seconds
const glide = 3;
const settle = 1;
const flashRise = 0.12;
const flashFor = 0.5;

// the radius of each kind of planet, a moon, a star and a station's size, in a system's units; a sensor contact's glow is large, so
// an energy signature fills a good part of the view as the ship closes in
const radii: Record<string, number> = { J: 0.09, D: 0.022 };
const planetRadius = 0.04;
const moonRadius = 0.018;
const starRadius = 0.1;
const stationSize = 0.012;
const wormholeRadius = 0.03;
const contactRadius = 0.15;

// how near the ship comes to a wormhole for it to open, in a system's units, and how long it takes to open, and to close once the
// ship is further off, in seconds
const wakes = 2.5;
const opening = 8;
const closing = 3;

// how far before a wormhole's middle the camera ends up as the ship enters it, as a share of its radius, so it fills the view
const entering = 0.2;

// how far ahead the end of a conduit comes into view, as far off as the furthest of the stars and its rings, in a system's units
const sighting = 3;

// how fast the stars stream past at warp 1 and at the highest warp factor; faster in between as the ship's speed rises, and slower as
// it slows from warp; otherwise they stay still
const paces = { light: 0.8, top: 2.2 };

let plan: Plan = still({ x: 0, y: 0, h: 0, yaw: 0 });
let bodies: Body[] = [];
let ship: Ship | null = null;

// each wormhole's mouth the ship has come near, by where it lies: whether it is opening or closing, since when, and how open it was then
const mouths = new Map<string, { open: boolean; since: number; from: number }>();

// a smooth start and finish to a turn from 0 to 1
function ease(t: number): number {
	return t * t * (3 - 2 * t);
}

// a leg at impulse between two moments, or none when they are the same
function cruising(start: number, end: number): Leg {
	return { warp: 0, departs: start, moves: start, jumps: null, arrives: end, drawn: false, initial: 0 };
}

// the camera staying where it is
function still(at: Camera): Plan {
	return { from: at, to: at, turn: [0, 0], leg: cruising(0, 0) };
}

// the stars, planets, moons, stations, wormholes and sensor contacts of the systems, with an assimilated planet looking the Borg's
function layout(systems: Layout[]): Body[] {
	return systems.flatMap(system => [
		{ kind: "star", look: system.star, name: system.name, x: system.x, y: system.y, r: starRadius },
		...system.planets.map((planet): Body => ({ kind: "planet", look: planet.assimilated ? "borg" : planet.class, name: planet.name, x: planet.x, y: planet.y, r: planet.moon ? moonRadius : radii[planet.class] ?? planetRadius })),
		...system.stations.map((station): Body => ({ kind: "station", look: "", name: station.name, x: station.x, y: station.y, r: stationSize })),
		...system.wormholes.map((wormhole): Body => ({ kind: "wormhole", look: "", name: wormhole.name, x: wormhole.x, y: wormhole.y, r: wormholeRadius })),
		...system.contacts.map((contact): Body => ({ kind: "contact", look: "", name: contact.name, x: contact.x, y: contact.y, r: contactRadius }))
	]);
}

// how open a wormhole's mouth is, from 0 when closed to 1, as it opens smoothly or closes from where it was
function level(mouth: { open: boolean; since: number; from: number } | undefined, time: number): number {
	const done = mouth ? ease(Math.min(1, Math.max(0, (time - mouth.since) / (mouth.open ? opening : closing)))) : 0;
	return !mouth ? 0 : mouth.open ? mouth.from + (1 - mouth.from) * done : mouth.from * (1 - done);
}

// how open a body is: a wormhole's mouth opens as the ship comes near it and closes once it is further off, and anything else is
// always there
function openness(body: Body, at: Camera, time: number): number {
	const key = `${body.x},${body.y}`;
	const mouth = mouths.get(key);
	const near = Math.hypot(body.x - at.x, body.y - at.y) < wakes;
	if (body.kind === "wormhole" && near !== (mouth?.open ?? false)) {
		mouths.set(key, { open: near, since: time, from: level(mouth, time) });
	}
	return body.kind === "wormhole" ? level(mouths.get(key), time) : 1;
}

// where the camera rests at a body, facing along a heading: just inside a wormhole's mouth as it enters, so it fills the view; docked
// beside a station, with it to the right; above and before a planet in orbit, so it fills the lower part of the view; or further off,
// with the planet ahead and below
function restAt(body: Body, yaw: number, orbiting: boolean): Camera {
	const ahead = { x: Math.cos(yaw), y: Math.sin(yaw) };
	const right = { x: Math.sin(yaw), y: -Math.cos(yaw) };
	if (body.kind === "wormhole") {
		return { x: body.x - ahead.x * body.r * entering, y: body.y - ahead.y * body.r * entering, h: 0, yaw };
	} else if (body.kind === "station") {
		const back = body.r / 0.14;
		return { x: body.x - ahead.x * back - right.x * 0.3 * back, y: body.y - ahead.y * back - right.y * 0.3 * back, h: 0, yaw };
	}
	const back = body.r / (orbiting ? 0.9 : 0.25);
	return { x: body.x - ahead.x * back, y: body.y - ahead.y * back, h: body.r * 1.17, yaw };
}

// where the ship's camera rests: docked at its station, in orbit of its planet, near the planet it stopped by, or where it is in its
// system, or in deep space
function resting(next: Ship): Camera {
	const at = next.at;
	const station = bodies.find(body => body.kind === "station" && body.name === next.docked);
	const orbiting = bodies.find(body => body.kind === "planet" && body.name === next.orbit);
	const near = bodies.find(body => body.kind === "planet" && body.x === at.x && body.y === at.y);
	if (station) {
		return restAt(station, next.heading, true);
	} else if (orbiting) {
		return restAt(orbiting, next.heading, true);
	} else if (near) {
		return restAt(near, next.heading, false);
	}
	return { ...at, h: 0, yaw: next.heading };
}

// where a journey begins, as the viewer opens part way through it: where the ship set off, facing its heading
function setOff(next: Ship, course: NonNullable<Ship["course"]>): Camera {
	return { ...course.start, h: 0, yaw: next.heading };
}

// where a journey ends: in orbit of its planet, docked at its station or entering its wormhole at impulse, or where it drops out of
// warp or stops short of what it approached
function ending(next: Ship, course: NonNullable<Ship["course"]>): Camera {
	const target = bodies.find(body => body.kind === "station" ? body.name === course.station : body.kind === "wormhole" ? body.name === course.wormhole : body.kind === "planet" && body.name === course.planet);
	return !course.warp && !course.short && target ? restAt(target, next.heading, true) : { ...course.end, h: 0, yaw: next.heading };
}

// how far the camera's leg runs, from where it was to where it is going, in units
function span(): number {
	return Math.hypot(plan.to.x - plan.from.x, plan.to.y - plan.from.y);
}

// where the camera is and the way it faces: turning, then moving along its leg as the ship does
function camera(time: number): Camera {
	const yaw = plan.from.yaw + shortest(plan.to.yaw - plan.from.yaw) * ease(through(time, ...plan.turn));
	const done = way(plan.leg, span(), time);
	return { x: plan.from.x + (plan.to.x - plan.from.x) * done, y: plan.from.y + (plan.to.y - plan.from.y) * done, h: plan.from.h + (plan.to.h - plan.from.h) * done, yaw };
}

// how fast the stars stream past: only at warp, faster as the ship's speed rises from warp 1 towards its highest warp factor, in
// steps of the logarithm of its speed, so they slow with it as it drops out
export function pace(time: number): number {
	const speeds = ship!.speeds;
	const speed = warpingOn(plan.leg, span(), time);
	return atWarp(plan.leg, time) && time < plan.leg.arrives ? Math.max(0, paces.light + (paces.top - paces.light) * Math.log(speed / speeds.light) / Math.log(speeds.top / speeds.light)) : 0;
}

// inside a wormhole, how far ahead its conduit ends at the far mouth, as far off as the stars are, or null outside one
export function tunnel(time: number): number | null {
	const mouth = ship?.transit?.mouth,
			at = camera(time);
	return mouth ? Math.max(0, ((mouth.x - at.x) * Math.cos(at.yaw) + (mouth.y - at.y) * Math.sin(at.yaw)) / sighting) : null;
}

function same(a: Camera, b: Camera): boolean {
	return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.h - b.h) + Math.abs(shortest(a.yaw - b.yaw)) < 1e-9;
}

// follow the ship as the computer core sends it, playing each journey to the times it gives from where the camera is; while the
// viewer is closed, or as it opens, the camera is put straight where it would be
export function follow(next: Ship, now: number, running: boolean): void {
	const before = ship,
			here = camera(now),
			course = next.course,
			transit = next.transit,
			journey = course ?? transit;
	ship = next;
	bodies = layout(next.systems);
	if (running && journey && journey.id === (before?.course ?? before?.transit)?.id) {

		// the journey under way, as already planned, such as the ship jumping to warp on time
	} else if (course) {

		// a journey: turning to the heading, then moving at impulse, or gathering speed and jumping to warp, or on at warp, or turning as
		// it goes when it begins on the move, as when a wormhole draws it in
		const leg = timed(course, now),
				from = running ? here : setOff(next, course);
		plan = { from, to: ending(next, course), turn: [leg.departs, leg.departs + turnFor(from.yaw, next.heading)], leg };
	} else if (transit) {

		// through a wormhole: jumping to warp at its mouth, on through the conduit, and dropping out of warp past its far mouth
		const leg = timed(transit, now);
		plan = { from: { ...transit.start, h: 0, yaw: next.heading }, to: { ...transit.end, h: 0, yaw: next.heading }, turn: [leg.departs, leg.moves], leg };
	} else {

		// at rest: settling where a journey ended, or gliding to where the ship now is, such as out of orbit, turning to its heading
		const target = resting(next);
		const arrived = Boolean(before?.course && !before.course.warp);
		plan = !running ? still(target) : same(plan.to, target) ? plan : { from: here, to: target, turn: [now, now + turnFor(here.yaw, target.yaw)], leg: cruising(now, now + (arrived ? settle : glide)) };
	}
}

// the ship's view this frame: each body in front of the camera, in perspective, from the furthest to the nearest, if it is big enough
// to see, with a wormhole as open as the ship's nearness makes it, but not the far mouth of the one the ship is passing through, so its
// conduit ends in open space; the subject is the station docked at, the planet orbited or bound for, the wormhole or contact bound
// for, or the star
export function frame(time: number): Frame {
	const at = camera(time);
	const ahead = { x: Math.cos(at.yaw), y: Math.sin(at.yaw) };
	const right = { x: Math.sin(at.yaw), y: -Math.cos(at.yaw) };
	const seen = bodies.filter(body => !(body.kind === "wormhole" && body.name === ship?.transit?.wormhole)).map(body => {
		const forward = (body.x - at.x) * ahead.x + (body.y - at.y) * ahead.y;
		const side = (body.x - at.x) * right.x + (body.y - at.y) * right.y;
		const r = (body.kind === "station" ? body.r / (0.14 * forward) : body.r / forward) * openness(body, at, time);
		return { body, forward, pose: { x: focal * side / forward, y: focal * at.h / forward, r: focal * r } };
	}).filter(({ forward, pose }) => forward > 0.001 && pose.r >= smallest && Math.abs(pose.x) < 3 + pose.r && pose.y - pose.r < 2 && pose.r < 30);
	const name = ship?.docked ?? ship?.orbit ?? ship?.course?.station ?? ship?.course?.wormhole ?? ship?.course?.contact ?? ship?.course?.planet ?? "";
	const subject = seen.find(({ body }) => body.kind !== "star" && body.name === name) ?? seen.find(({ body }) => body.kind === "star");
	const jump = plan.leg.jumps;
	const flash = jump === null ? 0 : time < jump ? Math.max(0, 1 - (jump - time) / flashRise) : Math.max(0, 1 - (time - jump) / flashFor);

	// the ship shaking as it is drawn into a wormhole's mouth, harder the nearer it comes
	const shake = plan.leg.drawn && time < plan.leg.arrives ? through(time, drawnFrom(plan.leg), plan.leg.arrives) ** 2 : 0;
	return {
		yaw: at.yaw,
		sights: seen.sort((a, b) => b.forward - a.forward).map(({ body, pose }) => ({ kind: body.kind, look: body.look, name: body.name, pose })),
		focus: subject ? { x: Math.max(-0.45, Math.min(0.45, subject.pose.x)), y: Math.max(-0.45, Math.min(0.45, subject.pose.y)) } : { x: 0, y: 0 },
		pace: pace(time),
		flash,
		shake,
		conduit: tunnel(time)
	};
}

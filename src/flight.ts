import { bayAside, bayBack, berthAt, inBay } from "../shared/dock.ts";
import { atWarp, drawnFrom, ends, shortest, through, timed, turnFor, unberthing, warpingOn, way, type Leg } from "../shared/motion.ts";
import type { Layout, PhenomenonView, Ship, VesselView } from "./api.ts";
import type { Pose } from "./bodies.ts";
import type { Combat } from "./vessels.ts";

// the ship's own view on the main viewer: a camera moving through space as the ship does, to the times the computer core gives, at
// its real speed, slowly at impulse and fast at warp; every star, planet and station of the systems it is in, has left and is bound
// for is where it really lies, drawn at the size it really appears, so each comes into view when the ship is near enough to see it,
// and grows or shrinks as the ship nears or leaves it, however fast it goes

// a point in space, in a system's units: east and north of Sol's star, with each system placed by where it lies on the chart, and the
// height above the plane planets lie in
type Point = { x: number; y: number; h: number };

// where the camera is, and the way it faces in radians anticlockwise from east
type Camera = Point & { yaw: number };

// a star, planet, station, wormhole, sensor contact, vessel or phenomenon: what it is, how it looks, its name, where it lies, its
// radius, or a station's size, the way a station's docking bay runs, and a vessel's part in a fight
// a body in front of the camera: how far ahead, to the side and above the ship's plane it is, and how it is drawn
type Sighted = { body: Body; forward: number; side: number; up: number; pose: Pose };

type Body = { kind: "star" | "planet" | "station" | "wormhole" | "contact" | "vessel" | "phenomenon" | "beacon"; look: string; name: string; x: number; y: number; r: number; bay: number; combat?: Combat };

// how the camera moves: from where it was, turning to a heading between two times, and moving to where it is going along a leg, on
// the clock the frames are drawn by, as the ship does, or gliding there at impulse when it comes to rest somewhere new; leaving a dock
// it first glides out of the bay from its berth, and docking it keeps the station ahead as it lines up, then glides on into the berth
type Plan = { from: Camera; to: Camera; turn: [number, number]; leg: Leg; out: Camera | null; into: Camera | null; watch: { x: number; y: number } | null };

// a station's docking bay as the camera sees it: how far its middle is ahead of the camera, to the right and above, the way along it
// and across it to its right, each as how far ahead and to the right a unit along it goes, and where its station is from its middle,
// along and across it, in a system's units
export type Bay = { forward: number; side: number; up: number; along: { f: number; s: number }; across: { f: number; s: number }; station: { along: number; across: number } };

// a body as the camera sees it this frame: what it is, its name, and where it is drawn, or for a station's docking bay, how it lies,
// and for a vessel, its part in a fight
export type Sight = { kind: Body["kind"] | "bay"; look: string; name: string; pose: Pose; bay: Bay | null; combat: Combat | null };

// what the ship's view shows this frame: the way the camera faces, what it sees from far to near, the subject magnification brings to
// the middle, how fast the stars stream past, only at warp, how bright the flash of the jump to warp is, and, inside a wormhole, how far
// ahead its conduit ends at the far mouth, as far off as the stars are, or null outside one, and the phenomenon the camera is inside,
// by how it looks, and how far inside, from 0 at its edge to 1, or null outside any
export type Frame = { yaw: number; sights: Sight[]; focus: { x: number; y: number }; pace: number; flash: number; shake: number; conduit: number | null; immersion: { look: string; amount: number } | null };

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

// how big a warning beacon is, in a system's units, large enough to see from beside the mouth it marks
const beaconSize = 0.012;
const contactRadius = 0.15;

// how near a station's docking bay is drawn, in a system's units
const bayRange = 0.8;

// how near the ship comes to a wormhole for it to open, in a system's units, and how long it takes to open, and to close once the
// ship is further off, in seconds
const wakes = 2.5;
const opening = 8;
const closing = 3;

// how far before a wormhole's middle the camera ends up as the ship enters it, as a share of its radius, so it fills the view
const entering = 0.2;

// how far ahead the end of a conduit comes into view, as far off as the furthest of the stars and its rings, in a system's units
const sighting = 3;

// how far either side of a phenomenon's edge the view passes from outside it to inside, as a share of its radius
const immersing = 0.15;

// how fast the stars stream past at warp 1 and at the highest warp factor; faster in between as the ship's speed rises, and slower as
// it slows from warp; otherwise they stay still
export const paces = { light: 0.8, top: 2.2 };

let plan: Plan = still({ x: 0, y: 0, h: 0, yaw: 0 });
let bodies: Body[] = [];
let ship: Ship | null = null;

// the vessels and phenomena as the computer core last sent them, each with when it arrived, in seconds on the frames' clock
let fleet: { vessel: VesselView; at: number }[] = [];
let drifting: { phenomenon: PhenomenonView; at: number }[] = [];

// each wormhole's mouth the ship has come near, by where it lies: whether it is opening or closing, since when, and how open it was then
const mouths = new Map<string, { open: boolean; since: number; from: number }>();

// a smooth start and finish to a turn from 0 to 1
function ease(t: number): number {
	return t * t * (3 - 2 * t);
}

// a leg at impulse between two moments, or none when they are the same
function cruising(start: number, end: number): Leg {
	return { warp: 0, departs: start, moves: start, jumps: null, arrives: end, drawn: false, initial: 0, clears: 0, berths: 0 };
}

// the camera staying where it is
function still(at: Camera): Plan {
	return { from: at, to: at, turn: [0, 0], leg: cruising(0, 0), out: null, into: null, watch: null };
}

// the way from one place to another, or a way of its own when they are the same
function towards(from: { x: number; y: number }, to: { x: number; y: number }, otherwise: number): number {
	return Math.hypot(to.x - from.x, to.y - from.y) > 1e-9 ? Math.atan2(to.y - from.y, to.x - from.x) : otherwise;
}

// the stars, planets, moons, stations, wormholes and sensor contacts of the systems, with an assimilated planet looking the Borg's
function layout(systems: Layout[]): Body[] {
	return systems.flatMap(system => [
		{ kind: "star", look: system.star, name: system.name, x: system.x, y: system.y, r: starRadius, bay: 0 },
		...system.planets.map((planet): Body => ({ kind: "planet", look: planet.assimilated ? "borg" : planet.look, name: planet.name, x: planet.x, y: planet.y, r: planet.moon ? moonRadius : radii[planet.class] ?? planetRadius, bay: 0 })),
		...system.stations.map((station): Body => ({ kind: "station", look: station.look, name: station.name, x: station.x, y: station.y, r: stationSize, bay: station.bay })),
		...system.wormholes.map((wormhole): Body => ({ kind: "wormhole", look: wormhole.look, name: wormhole.name, x: wormhole.x, y: wormhole.y, r: wormholeRadius, bay: 0 })),
		...system.contacts.map((contact): Body => ({ kind: "contact", look: "", name: contact.name, x: contact.x, y: contact.y, r: contactRadius, bay: 0 })),
		...system.beacons.map((at): Body => ({ kind: "beacon", look: "", name: "warning beacon", x: at.x, y: at.y, r: beaconSize, bay: 0 }))
	]);
}

// the vessels as the computer core sends them, as they arrive on the frames' clock
export function setVessels(list: VesselView[], now: number): void {
	fleet = list.map(vessel => ({ vessel, at: now }));
}

// the phenomena as the computer core sends them, as they arrive on the frames' clock
export function setPhenomena(list: PhenomenonView[], now: number): void {
	drifting = list.map(phenomenon => ({ phenomenon, at: now }));
}

// the phenomena this frame, each moved on along its heading at its speed since it was sent, for no more than the second until the next
function phenomena(time: number): Body[] {
	return drifting.map(({ phenomenon, at }) => {
		const gone = Math.min(1, Math.max(0, time - at));
		return {
			kind: "phenomenon",
			look: phenomenon.look,
			name: phenomenon.name,
			x: phenomenon.x + Math.cos(phenomenon.heading) * phenomenon.speed * gone,
			y: phenomenon.y + Math.sin(phenomenon.heading) * phenomenon.speed * gone,
			r: phenomenon.radius,
			bay: 0
		};
	});
}

// the phenomenon the camera is deepest inside, and how far, rising from nothing just outside its edge to full just inside it
function immersion(drifts: Body[], at: Camera): Frame["immersion"] {
	return drifts.map(body => ({ look: body.look, amount: Math.min(1, Math.max(0, (body.r * (1 + immersing) - Math.hypot(body.x - at.x, body.y - at.y)) / (body.r * immersing * 2))) }))
		.filter(inside => inside.amount > 0)
		.sort((a, b) => b.amount - a.amount)[0] ?? null;
}

// a time the computer core gives, in milliseconds from when it was sent, on the frames' clock, or null for never
function clocked(from: number | null, at: number): number | null {
	return from === null ? null : at + from / 1000;
}

// the vessels this frame, each moved on along its heading at its speed since it was sent, for no more than the second until the next
function vessels(time: number): Body[] {
	return fleet.map(({ vessel, at }) => {
		const gone = Math.min(1, Math.max(0, time - at));
		return {
			kind: "vessel",
			look: vessel.look,
			name: vessel.name,
			x: vessel.x + Math.cos(vessel.heading) * vessel.speed * gone,
			y: vessel.y + Math.sin(vessel.heading) * vessel.speed * gone,
			r: vessel.size,
			bay: 0,
			combat: { beam: vessel.beam, fired: clocked(vessel.fired, at), struck: clocked(vessel.struck, at), weapon: vessel.weapon, destroyed: clocked(vessel.destroyed, at) }
		};
	});
}

// the way along a heading, and to its right
function axes(yaw: number): { ahead: { x: number; y: number }; right: { x: number; y: number } } {
	return { ahead: { x: Math.cos(yaw), y: Math.sin(yaw) }, right: { x: Math.sin(yaw), y: -Math.cos(yaw) } };
}

// the berth of a station's docking bay, facing the way it runs
function berthed(station: Body): Camera {
	return { ...inBay(station, station.bay, berthAt), h: 0, yaw: station.bay };
}

// the station a course docks at, at impulse, or none
function docking(course: NonNullable<Ship["course"]>): Body | undefined {
	return course.warp || course.short ? undefined : bodies.find(body => body.kind === "station" && body.name === course.station);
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

// where the camera rests at a body, facing along a heading: just inside a wormhole's mouth as it enters, so it fills the view; above
// and before a planet in orbit, so it fills the lower part of the view; or further off, with the planet ahead and below
function restAt(body: Body, yaw: number, orbiting: boolean): Camera {
	const { ahead } = axes(yaw),
			back = body.kind === "wormhole" ? body.r * entering : body.r / (orbiting ? 0.9 : 0.25);
	return { x: body.x - ahead.x * back, y: body.y - ahead.y * back, h: body.kind === "wormhole" ? 0 : body.r * 1.17, yaw };
}

// where the ship's camera rests, facing its heading: off the planet it is at, in orbit or not, or where the ship is, such as in a
// docking bay's berth or clear of its front, or in deep space
function resting(next: Ship): Camera {
	const near = bodies.find(body => body.kind === "planet" && body.x === next.at.x && body.y === next.at.y);
	return near ? restAt(near, next.heading, near.name === next.orbit) : { ...next.at, h: 0, yaw: next.heading };
}

// where a journey begins, as the viewer opens part way through it: where the ship set off, facing its heading
function setOff(next: Ship, course: NonNullable<Ship["course"]>): Camera {
	return { ...course.start, h: 0, yaw: next.heading };
}

// where a journey ends: lined up behind its station's docking bay, facing the station, in orbit of its planet or entering its
// wormhole at impulse, or where it drops out of warp or stops short of what it approached
function ending(next: Ship, course: NonNullable<Ship["course"]>): Camera {
	const station = docking(course),
			target = bodies.find(body => body.kind === "wormhole" ? body.name === course.wormhole : body.kind === "planet" && body.name === course.planet);
	return station ? { ...course.end, h: 0, yaw: towards(course.end, station, station.bay) }
		: !course.warp && !course.short && target ? restAt(target, next.heading, true)
		: { ...course.end, h: 0, yaw: next.heading };
}

// how far the camera's leg runs, from where it was to where it is going, in units
function span(): number {
	return Math.hypot(plan.to.x - plan.from.x, plan.to.y - plan.from.y);
}

// the point part way from one place to another, facing a way
function between(from: Camera, to: Camera, done: number, yaw: number): Camera {
	return { x: from.x + (to.x - from.x) * done, y: from.y + (to.y - from.y) * done, h: from.h + (to.h - from.h) * done, yaw };
}

// where the camera is and the way it faces: gliding out of a docking bay, turning, then moving along its leg as the ship does, keeping
// the station it docks at ahead, and gliding into a docking bay, turning to face the way it runs as it begins to
function camera(time: number): Camera {
	const leg = plan.leg,
			cleared = leg.departs + leg.clears,
			berthing = ends(leg);
	if (plan.out && time < cleared) {
		return between(plan.out, plan.from, ease(through(time, leg.departs, cleared)), plan.out.yaw);
	} else if (plan.into && time > berthing) {
		const turned = ease(through(time, berthing, berthing + turnFor(plan.to.yaw, plan.into.yaw)));
		return between(plan.to, plan.into, ease(through(time, berthing, leg.arrives)), plan.to.yaw + shortest(plan.into.yaw - plan.to.yaw) * turned);
	}
	const at = between(plan.from, plan.to, way(leg, span(), time), 0),
			facing = plan.watch ? towards(at, plan.watch, plan.to.yaw) : plan.to.yaw;
	return { ...at, yaw: plan.from.yaw + shortest(facing - plan.from.yaw) * ease(through(time, ...plan.turn)) };
}

// how fast the stars stream past: only while the ship is going faster than light, faster as its speed rises from warp 1 towards its
// highest warp factor, in steps of the logarithm of its speed, so they slow with it as it drops out and stop as it falls below light
export function pace(time: number): number {
	const speeds = ship!.speeds,
			speed = warpingOn(plan.leg, span(), time);
	return atWarp(plan.leg, time) && time < plan.leg.arrives && speed >= speeds.light ? paces.light + (paces.top - paces.light) * Math.log(speed / speeds.light) / Math.log(speeds.top / speeds.light) : 0;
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

		// a journey: gliding out of the docking bay it was in, turning to the heading, then moving at impulse, or gathering speed and
		// jumping to warp, or on at warp, or turning as it goes when it begins on the move, as when a wormhole draws it in, and docking,
		// lining up behind the bay to glide into it
		const leg = timed(course, now),
				left = leg.clears ? bodies.find(body => body.kind === "station" && body.name === course.leaving) : undefined,
				out = left ? (running ? here : berthed(left)) : null,
				station = docking(course),
				from = out ? { ...course.start, h: 0, yaw: out.yaw } : running ? here : setOff(next, course),
				facing = station ? towards(from, station, next.heading) : next.heading;
		plan = {
			from,
			to: ending(next, course),
			turn: [leg.departs + leg.clears, leg.departs + leg.clears + turnFor(from.yaw, facing)],
			leg,
			out,
			into: station ? berthed(station) : null,
			watch: station ? { x: station.x, y: station.y } : null
		};
	} else if (transit) {

		// through a wormhole: at warp from its mouth, on through the conduit, and dropping out of warp past its far mouth
		const leg = timed(transit, now);
		plan = { from: { ...transit.start, h: 0, yaw: next.heading }, to: { ...transit.end, h: 0, yaw: next.heading }, turn: [leg.departs, leg.moves], leg, out: null, into: null, watch: null };
	} else {

		// at rest: settling where a journey ended, gliding slowly out of a docking bay, or gliding to where the ship now is, such as out of
		// orbit, turning to its heading
		const target = resting(next),
				arrived = Boolean(before?.course && !before.course.warp),
				undocked = Boolean(before?.docked && !next.docked);
		plan = !running ? still(target) : same(plan.to, target) ? plan : { from: here, to: target, turn: [now, now + turnFor(here.yaw, target.yaw)], leg: cruising(now, now + (undocked ? unberthing : arrived ? settle : glide)), out: null, into: null, watch: null };
	}
}

// whether a planet hides something further off: the line of sight from the camera, at a height, to it passes through the planet
function hides(planet: Sighted, thing: Sighted, h: number): boolean {
	const to = { f: thing.forward, s: thing.side, u: thing.up - h },
			off = { f: planet.forward, s: planet.side, u: -h },
			along = Math.min(1, Math.max(0, (off.f * to.f + off.s * to.s + off.u * to.u) / (to.f ** 2 + to.s ** 2 + to.u ** 2)));
	return Math.hypot(off.f - to.f * along, off.s - to.s * along, off.u - to.u * along) < planet.body.r;
}

// the ship's view this frame: each body in front of the camera, in perspective, from the furthest to the nearest, a vessel flying at the
// ship's own height and before any planet that doesn't hide it, if it is big enough to see, with a wormhole as open as the ship's nearness makes it, but not the far mouth of the one the ship is passing through, so its
// conduit ends in open space, the vessels and phenomena where they are now, and the docking bay of each station near enough, by its
// middle; the subject is a vessel in view, a phenomenon in view, the station docked at, the planet orbited or bound for, the wormhole or
// contact bound for, or the star
export function frame(time: number): Frame {
	const at = camera(time);
	const { ahead, right } = axes(at.yaw);
	const drifts = phenomena(time);
	const seen = [...bodies, ...vessels(time), ...drifts].filter(body => !(body.kind === "wormhole" && body.name === ship?.transit?.wormhole)).map(body => {
		const forward = (body.x - at.x) * ahead.x + (body.y - at.y) * ahead.y;
		const side = (body.x - at.x) * right.x + (body.y - at.y) * right.y;
		const r = (body.kind === "station" ? body.r / (0.14 * forward) : body.r / forward) * openness(body, at, time);
		const up = body.kind === "vessel" ? at.h : 0;
		return { body, forward, side, up, pose: { x: focal * side / forward, y: focal * (at.h - up) / forward, r: focal * r }, bay: null as Bay | null };
	}).filter(({ forward, pose }) => forward > 0.001 && pose.r >= smallest && Math.abs(pose.x) < 3 + pose.r && pose.y - pose.r < 2 && pose.r < 30);
	const bays = bodies.filter(body => body.kind === "station").map(body => {
		const middle = inBay(body, body.bay, 0),
				way = axes(body.bay),
				forward = (middle.x - at.x) * ahead.x + (middle.y - at.y) * ahead.y,
				bay: Bay = {
					forward,
					side: (middle.x - at.x) * right.x + (middle.y - at.y) * right.y,
					up: -at.h,
					along: { f: way.ahead.x * ahead.x + way.ahead.y * ahead.y, s: way.ahead.x * right.x + way.ahead.y * right.y },
					across: { f: way.right.x * ahead.x + way.right.y * ahead.y, s: way.right.x * right.x + way.right.y * right.y },
					station: { along: bayBack, across: bayAside }
				};
		return { body, forward, pose: { x: 0, y: 0, r: 0 }, bay, near: Math.hypot(middle.x - at.x, middle.y - at.y) };
	}).filter(({ near }) => near < bayRange);
	const planets = seen.filter(({ body }) => body.kind === "planet"),
			depth = (item: Sighted) => item.body.kind === "vessel" ? Math.min(item.forward, ...planets.filter(planet => planet.forward < item.forward && !hides(planet, item, at.h)).map(planet => planet.forward - planet.body.r)) : item.forward;
	const name = ship?.docked ?? ship?.orbit ?? ship?.course?.station ?? ship?.course?.wormhole ?? ship?.course?.contact ?? ship?.course?.planet ?? "";
	const subject = seen.find(({ body }) => body.kind === "vessel") ?? seen.find(({ body }) => body.kind === "phenomenon") ?? seen.find(({ body }) => body.kind !== "star" && body.name === name) ?? seen.find(({ body }) => body.kind === "star");
	const jump = plan.leg.jumps;
	const flash = jump === null ? 0 : time < jump ? Math.max(0, 1 - (jump - time) / flashRise) : Math.max(0, 1 - (time - jump) / flashFor);

	// the ship shaking as it is drawn into a wormhole's mouth, harder the nearer it comes
	const shake = plan.leg.drawn && time < plan.leg.arrives ? through(time, drawnFrom(plan.leg), plan.leg.arrives) ** 2 : 0;
	return {
		yaw: at.yaw,
		sights: [...seen.map(item => ({ ...item, depth: depth(item) })), ...bays.map(item => ({ ...item, depth: item.forward }))].sort((a, b) => b.depth - a.depth).map(({ body, pose, bay }) => ({ kind: bay ? "bay" : body.kind, look: body.look, name: body.name, pose, bay, combat: body.combat ?? null })),
		focus: subject ? { x: Math.max(-0.45, Math.min(0.45, subject.pose.x)), y: Math.max(-0.45, Math.min(0.45, subject.pose.y)) } : { x: 0, y: 0 },
		pace: pace(time),
		flash,
		shake,
		conduit: tunnel(time),
		immersion: immersion(drifts, at)
	};
}

import { playMessage, receive } from "../comms.ts";
import config from "../config.ts";
import { broadcast, onConnect } from "../events.ts";
import { push } from "../narrate.ts";
import { distance, edgeOf, findSystem, placeSpot, type Position, type System } from "../starmap.ts";
import type { PhenomenonView, VesselView } from "../../shared/view.ts";
import { hit, offlineList, recharge, shielded, working } from "./damage.ts";
import { impulseSpeed, inSpace } from "./measures.ts";
import { online, ship, weaponsReady } from "./model.ts";
import { whereNow } from "./navigation.ts";
import { hitShip, loseShip, onLost } from "./systems.ts";
import { findPhenomenonSpec, passed, phenomena, type Phenomenon } from "./phenomena.ts";
import { departed, ended, findSpec, findVessel, present, vessels, vesselsIn, type Doing, type Ended, type Hail, type Vessel } from "./vessels.ts";

// each vessel's program, run once a second: a hostile vessel closes in on the ship, hails it, waits for an answer, then beams aboard
// while the shields are down or fires on the ship, adapting to its shields; a messenger closes in and hails, then holds near the ship;
// either follows the ship about the system it is in, but not out of it; each phenomenon drifts on in a straight line, striking the ship
// while it is inside

// how far a vessel holds from the ship, as times its own radius, far enough to show above a planet the ship orbits
const holds = 16;

// how far to the left of the ship's heading a vessel comes in from, in radians, so it stays clear of a planet the ship orbits
const approachAngle = 0.6;

// the share of the way to its holding point a vessel covers each second as it brakes, and how near it, as a share of its holding
// distance, it comes before stopping
const brakes = 0.5;
const settles = 0.1;

// how long a vessel destroyed or going to warp stays on the main viewer, in milliseconds, and how fast it can go to warp, in a system's
// units each second
const lingers = 3000;
const warping = 40;

// how far a vessel has adapted to the ship's shields when it says so
const adaptedAt = 0.6;

// how long before a hostile vessel acts on an answered hail that it warns of locking on while the shields are down, in milliseconds
const warnsBefore = 10000;

// whether any vessels and phenomena were last shown, so the main viewer is told when the last one goes
const shown = { vessels: false, phenomena: false };

// how far a vessel holds from the ship, in a system's units
function holdsAt(vessel: Vessel): number {
	return vessel.spec.size * holds;
}

// whether the ship's shields would fail to stop anyone: lowered, knocked out or empty
function shieldsDown(): boolean {
	return !shielded(ship) || ship.charge <= 0;
}

// a vessel's name as said at the start of a sentence, as in "The Borg cube"
function called(vessel: Vessel): string {
	return `The ${vessel.spec.name}`;
}

// the vessel nearest the ship in the system it is in, or null when there is none
function nearestTo(where: { system: string | null; local: Position | null }): Vessel | null {
	const near = where.system && where.local ? vesselsIn(where.system) : [];
	return near.sort((a, b) => distance(a.at, where.local!) - distance(b.at, where.local!))[0] ?? null;
}

// the vessels as the main viewer draws them, each from where it was a second ago, moving on to where it is now
function view(vessel: Vessel, now: number): VesselView {
	const at = inSpace(findSystem(vessel.system)!, { x: vessel.at.x - Math.cos(vessel.heading) * vessel.step, y: vessel.at.y - Math.sin(vessel.heading) * vessel.step });
	return {
		name: vessel.spec.name,
		look: vessel.spec.look,
		size: vessel.spec.size,
		x: at.x,
		y: at.y,
		heading: vessel.heading,
		speed: vessel.step,
		beam: vessel.spec.weapons?.beam ?? "255, 160, 60",
		fired: vessel.fired === null ? null : vessel.fired - now,
		struck: vessel.struck ? vessel.struck - now : null,
		weapon: vessel.weapon,
		destroyed: vessel.doing.state === "destroyed" ? vessel.doing.ended - now : null
	};
}

// a phenomenon as the main viewer draws it, from where it was a second ago, drifting on to where it is now
function seen(phenomenon: Phenomenon): PhenomenonView {
	const at = inSpace(findSystem(phenomenon.system)!, { x: phenomenon.at.x - Math.cos(phenomenon.heading) * phenomenon.step, y: phenomenon.at.y - Math.sin(phenomenon.heading) * phenomenon.step });
	return { name: phenomenon.spec.name, look: phenomenon.spec.look, radius: phenomenon.spec.radius, x: at.x, y: at.y, heading: phenomenon.heading, speed: phenomenon.step };
}

// tell the browser where the vessels and phenomena are, while there are any, and once more as the last one goes
function show(): void {
	const now = Date.now();
	if (vessels.length || shown.vessels) {
		broadcast({ type: "vessels", vessels: vessels.map(vessel => view(vessel, now)) });
	}
	if (phenomena.length || shown.phenomena) {
		broadcast({ type: "phenomena", phenomena: phenomena.map(seen) });
	}
	shown.vessels = vessels.length > 0;
	shown.phenomena = phenomena.length > 0;
}

// where something brought into a system appears: at a planet, station or wormhole in it, or else so far off ahead of the ship, turned
// to its left by an angle, when the ship is near, or at the system's edge
function entry(system: System, from: string | null, off: number, near: Position | null, angle: number = 0): Position {
	const place = from ? { system, planet: system.planets.find(item => item.name === from) ?? null, station: system.stations?.find(item => item.name === from) ?? null, wormhole: system.wormholes?.find(item => item.name === from) ?? null } : null;
	return place ? placeSpot(place) : near ? { x: near.x + Math.cos(ship.heading + angle) * off, y: near.y + Math.sin(ship.heading + angle) * off } : { x: edgeOf(system), y: 0 };
}

// bring a vessel into a system, the ship's own when none is given: from a planet, station or wormhole in it, or else ahead and to the left of the ship,
// about as far off as it covers in so many seconds, or at the system's edge when the ship is elsewhere; a hail of its own replaces the
// one its kind sends, and it replaces any vessel of its kind already there
export function addVessel(name: string, systemName: string | null, from: string | null, arrives: number, hail: Hail | null): void {
	const spec = findSpec(name),
			where = whereNow(),
			system = findSystem(systemName ?? where.system ?? "");
	if (spec && system) {
		const near = where.system === system.name ? where.local : null,
				at = entry(system, from, spec.speed * impulseSpeed(1) * arrives, near, approachAngle);
		removeVessel(name);
		departed.delete(name);
		vessels.push({
			spec,
			hail: hail ?? spec.hail ?? null,
			system: system.name,
			at,
			heading: near ? Math.atan2(near.y - at.y, near.x - at.x) : 0,
			step: 0,
			doing: { state: "approaching" },
			warned: false,
			adapted: { shields: 0, weapons: 0 },
			announced: false,
			fired: null,
			weapon: null,
			shields: spec.program === "hostile",
			charge: spec.build.capacity,
			hull: 100,
			plating: 100,
			breaches: [],
			offline: [],
			integrity: false,
			struck: 0
		});
		show();
	}
}

// take a vessel out of space at once, by its name
function removeVessel(name: string): void {
	vessels.splice(0, vessels.length, ...vessels.filter(vessel => vessel.spec.name !== name));
}

// a vessel turns away from the ship and goes to warp, by its name
export function dismissVessel(name: string): void {
	const vessel = vessels.find(item => item.spec.name === name && present(item));
	if (vessel) {
		become(vessel, { state: "leaving", ended: Date.now() });
		broadcast({ type: "effect", sound: "warp" });
		show();
	}
}

// bring a phenomenon into a system, the ship's own when none is given: from a planet, station or wormhole in it, or else ahead of the
// ship, so far off that its edge reaches the ship in about so many seconds, or at the system's edge when the ship is elsewhere; it drifts
// towards where the ship is, or the system's star, and on past it as far again, replacing any phenomenon of its kind already there
export function addPhenomenon(name: string, systemName: string | null, from: string | null, arrives: number): void {
	const spec = findPhenomenonSpec(name),
			where = whereNow(),
			system = findSystem(systemName ?? where.system ?? "");
	if (spec && system) {
		const near = where.system === system.name ? where.local : null,
				step = spec.speed * impulseSpeed(1),
				at = entry(system, from, step * arrives + spec.radius, near),
				target = near ?? { x: 0, y: 0 };
		phenomena.splice(0, phenomena.length, ...phenomena.filter(phenomenon => phenomenon.spec.name !== name));
		passed.delete(name);
		phenomena.push({
			spec,
			system: system.name,
			at,
			heading: Math.atan2(target.y - at.y, target.x - at.x),
			step,
			state: "approaching",
			travelled: 0,
			reach: distance(at, target) * 2 + spec.radius,
			struck: null
		});
		show();
	}
}

// take every vessel and phenomenon out of space, and forget how those gone ended, as when a mission ends or the ship is lost
export function clearSpace(): void {
	vessels.length = 0;
	departed.clear();
	phenomena.length = 0;
	passed.clear();
	show();
}

// how a vessel ended, once it has stayed on the main viewer long enough to be gone, or null
function gone(vessel: Vessel, now: number): Ended | null {
	const end = ended(vessel);
	return end && now - end.ended >= lingers ? end : null;
}

// a vessel moves a second's worth: towards its holding point near the ship, braking as it nears it, while the ship is in its system and
// its impulse engines work, or on away from the ship faster and faster as it goes to warp
function move(vessel: Vessel, near: Position | null): void {
	const span = near ? distance(vessel.at, near) : 0,
			gap = Math.max(0, span - holdsAt(vessel)),
			speed = vessel.spec.speed * impulseSpeed(1);
	if (vessel.doing.state === "leaving") {
		vessel.step = Math.min(warping, Math.max(speed, vessel.step * 3));
	} else if (near && working(vessel, "impulse") && span > 1e-9) {
		vessel.heading = Math.atan2(near.y - vessel.at.y, near.x - vessel.at.x);
		vessel.step = Math.min(speed, gap <= holdsAt(vessel) * settles ? gap : gap * brakes);
	} else {
		vessel.step = 0;
	}
	vessel.at = { x: vessel.at.x + Math.cos(vessel.heading) * vessel.step, y: vessel.at.y + Math.sin(vessel.heading) * vessel.step };
}

// a vessel starts doing something else, turning away from the ship as it goes to warp
function become(vessel: Vessel, next: Doing): void {
	vessel.heading += next.state === "leaving" ? Math.PI : 0;
	vessel.doing = next;
}

// a vessel's hail is answered, while it is still waiting: a hostile one waits on, and a messenger holds near the ship
function answered(vessel: Vessel): void {
	if (vessels.includes(vessel) && vessel.doing.state === "hailing") {
		become(vessel, vessel.spec.program === "hostile" ? { state: "answered", answered: Date.now() } : { state: "holding" });
	}
}

// a vessel comes within its holding distance: it hails the ship when it has something to say, or a hostile one attacks at once
function arrive(vessel: Vessel, now: number): void {
	const hail = vessel.hail;
	if (hail) {
		become(vessel, { state: "hailing", hailed: now, message: receive(hail.from, hail.text, hail.voice ?? null, hail.clip ?? null, () => answered(vessel)) });
	} else {
		become(vessel, { state: vessel.spec.program === "hostile" ? "attacking" : "holding" });
	}
}

// a hostile vessel waits on its hail: it attacks so long after it is answered, warning first if the shields are down, or gives up
// waiting half as long again after hailing when no one answers
function wait(vessel: Vessel, doing: Extract<Doing, { state: "hailing" | "answered" }>, now: number): void {
	const patience = (vessel.spec.patience ?? 30) * 1000,
			lines = vessel.spec.lines;
	if (doing.state === "hailing" && now - doing.hailed >= patience * 1.5) {
		become(vessel, { state: "attacking" });
		push(lines.impatient ?? `${called(vessel)} is not waiting for an answer.`);
	} else if (doing.state === "answered" && now - doing.answered >= patience) {
		become(vessel, { state: "attacking" });
	} else if (doing.state === "answered" && !vessel.warned && shieldsDown() && now - doing.answered >= patience - warnsBefore) {
		vessel.warned = true;
		push(lines.locking ?? `${called(vessel)} is locking on to the crew. Recommend raising shields.`);
	}
}

// a hostile vessel beams aboard, and the ship is captured
function board(vessel: Vessel): void {
	push(vessel.spec.lines.boarding ?? `${called(vessel)} has beamed aboard. The ship has been captured.`);
	loseShip("captured");
}

// a hostile vessel fires on the ship, passing through the shields as far as it has adapted to them, and adapts further to them when they
// take the hit, saying so once it has adapted far enough
function fire(vessel: Vessel, now: number): void {
	const weapons = vessel.spec.weapons!,
			lines = vessel.spec.lines;
	if (vessel.fired === null) {
		push(lines.firing ?? `${called(vessel)} is firing.`);
	}
	vessel.fired = now;
	broadcast({ type: "effect", sound: weapons.sound });
	const outcome = hitShip(weapons.power, vessel.adapted.shields);
	if (vessels.includes(vessel) && outcome.absorbed > 0) {
		vessel.adapted.shields = Math.min(1, vessel.adapted.shields + (vessel.spec.adapts?.shields ?? 0));
		if (!vessel.announced && vessel.adapted.shields >= adaptedAt) {
			vessel.announced = true;
			if (vessel.spec.adaptSound) {
				broadcast({ type: "effect", sound: vessel.spec.adaptSound });
			}
			push(lines.adapted ?? `Warning: ${vessel.spec.name} has adapted to our shield frequency.`);
		}
	}
}

// a hostile vessel attacks as often as its weapons fire, while the ship is within their range: it beams aboard if the shields are down
// and the ship is within its reach, once it has warned it is locking on, and fires otherwise
function attack(vessel: Vessel, span: number, now: number): void {
	const weapons = vessel.spec.weapons,
			ready = weapons !== undefined && working(vessel, "weapons") && span <= weapons.range && (vessel.fired === null || now - vessel.fired >= weapons.every * 1000),
			reach = vessel.spec.boards !== undefined && span <= vessel.spec.boards && shieldsDown();
	if (ready && reach && vessel.warned) {
		board(vessel);
	} else if (ready && reach) {
		vessel.warned = true;
		vessel.fired = now;
		push(vessel.spec.lines.locking ?? `${called(vessel)} is locking on to the crew. Recommend raising shields.`);
	} else if (ready) {
		fire(vessel, now);
	}
}

// a second of a vessel's program: its shields recharge, it moves, and it does what it is doing; it forgets its warning of locking on once
// the shields are up again
function run(vessel: Vessel, where: { system: string | null; local: Position | null }, now: number): void {
	const near = where.system === vessel.system ? where.local : null;
	recharge(vessel, vessel.spec.build, now);
	move(vessel, near);
	const span = near ? distance(vessel.at, near) : Infinity,
			hostile = vessel.spec.program === "hostile",
			doing = vessel.doing;
	vessel.warned = vessel.warned && shieldsDown();
	if (doing.state === "approaching" && span <= holdsAt(vessel) * (1 + settles)) {
		arrive(vessel, now);
	} else if (hostile && (doing.state === "hailing" || doing.state === "answered")) {
		wait(vessel, doing, now);
	} else if (hostile && doing.state === "attacking") {
		attack(vessel, span, now);
	}
}

// a second of a phenomenon's drift: it moves on, engulfs the ship as it comes within its radius, striking it at once and as often as it
// strikes while the ship stays inside, and has passed once the ship is outside again, which the computer says
function drift(phenomenon: Phenomenon, where: { system: string | null; local: Position | null }, now: number): void {
	const lines = phenomenon.spec.lines,
			damage = phenomenon.spec.damage;
	phenomenon.at = { x: phenomenon.at.x + Math.cos(phenomenon.heading) * phenomenon.step, y: phenomenon.at.y + Math.sin(phenomenon.heading) * phenomenon.step };
	phenomenon.travelled += phenomenon.step;
	const inside = where.system === phenomenon.system && where.local !== null && distance(phenomenon.at, where.local) <= phenomenon.spec.radius;
	if (inside && phenomenon.state !== "engulfing") {
		phenomenon.state = "engulfing";
		push(lines.engulfing ?? `Warning: the ${phenomenon.spec.name} is upon us.`);
	} else if (!inside && phenomenon.state === "engulfing") {
		phenomenon.state = "passed";
		push(lines.passed ?? `We are clear of the ${phenomenon.spec.name}.`);
	}
	if (inside && (phenomenon.struck === null || now - phenomenon.struck >= damage.every * 1000)) {
		phenomenon.struck = now;
		hitShip(damage.power);
	}
}

// once a second: each vessel still there runs its program, unless the ship has been lost meanwhile, those destroyed or going to warp
// move on and are gone after a moment, each phenomenon drifts on until it has gone as far as it goes, and the main viewer is told where
// they are
function tick(): void {
	const now = Date.now(),
			where = whereNow();
	[...vessels].forEach(vessel => {
		if (vessels.includes(vessel) && present(vessel)) {
			run(vessel, where, now);
		} else if (vessels.includes(vessel)) {
			move(vessel, null);
		}
	});
	vessels.forEach(vessel => {
		const end = gone(vessel, now);
		if (end) {
			departed.set(vessel.spec.name, end.state);
		}
	});
	vessels.splice(0, vessels.length, ...vessels.filter(vessel => !gone(vessel, now)));
	[...phenomena].forEach(phenomenon => {
		if (phenomena.includes(phenomenon)) {
			drift(phenomenon, where, now);
		}
	});
	phenomena.filter(phenomenon => phenomenon.travelled >= phenomenon.reach).forEach(phenomenon => passed.add(phenomenon.spec.name));
	phenomena.splice(0, phenomena.length, ...phenomena.filter(phenomenon => phenomenon.travelled < phenomenon.reach));
	show();
}

// fire the ship's phasers or torpedoes at a vessel by name, or the nearest, while the weapons are ready and it is within their range
export function fireAt(name: string | null, weapon: "phaser" | "torpedo", reply: string[]): void {
	const where = whereNow(),
			target = name && where.system ? findVessel(where.system, name) : nearestTo(where),
			span = target && where.local ? distance(target.at, where.local) : Infinity;
	if (!weaponsReady()) {
		reply.push("Unable to comply. Weapons are offline.");
	} else if (!target) {
		reply.push("There is no target.");
	} else if (span > config.ship.weaponsRange) {
		reply.push(`Unable to comply. ${called(target)} is out of weapons range.`);
	} else {
		strike(target, weapon, reply);
	}
}

// the ship's weapons hit a vessel, less as far as it has adapted to them, and it adapts further; a hostile vessel attacks at once, and
// one whose hull fails is destroyed
function strike(vessel: Vessel, weapon: "phaser" | "torpedo", reply: string[]): void {
	const now = Date.now(),
			immune = vessel.adapted.weapons >= 1,
			power = (weapon === "torpedo" ? config.ship.torpedoPower : config.ship.phaserPower) * (1 - vessel.adapted.weapons),
			outcome = hit(vessel, vessel.spec.build, power, now);
	broadcast({ type: "effect", sound: weapon === "torpedo" ? "torpedo" : "phaser" });
	vessel.weapon = weapon;
	vessel.adapted.weapons = Math.min(1, vessel.adapted.weapons + (vessel.spec.adapts?.weapons ?? 0));
	become(vessel, vessel.hull <= 0 ? { state: "destroyed", ended: now } : vessel.spec.program === "hostile" ? { state: "attacking" } : vessel.doing);
	if (vessel.hull <= 0) {
		reply.push(`Direct hit. ${called(vessel)} has been destroyed.`);
	} else if (immune) {
		reply.push(vessel.spec.lines.immune ?? `Direct hit. No effect. ${called(vessel)} has adapted to our weapons.`);
	} else if (outcome.lost > 0) {
		reply.push(`Direct hit. Their hull integrity is at ${Math.round(vessel.hull)} percent.`);
	} else {
		reply.push(`Direct hit. Their shields are at ${Math.round(vessel.charge / vessel.spec.build.capacity * 100)} percent.`);
	}
	show();
}

// hail a vessel by name, or the nearest: one waiting on its own hail is put on screen, and any other answers as it does
export function hailVessel(name: string | null, reply: string[]): void {
	const where = whereNow(),
			target = name && where.system ? findVessel(where.system, name) : nearestTo(where);
	if (!online("communications")) {
		reply.push(`Unable to comply. ${offlineList(["communications"])}`);
	} else if (!target) {
		reply.push("There is no one to hail.");
	} else if (target.doing.state === "hailing") {
		reply.push("On screen.");
		playMessage(target.doing.message);
	} else {
		reply.push(target.spec.lines.hailed ?? "There is no response.");
	}
}

// rotate the shield harmonics, undoing what every vessel has adapted to them, while the shields are raised
export function rotateHarmonics(reply: string[]): void {
	if (!online("shields")) {
		reply.push(`Unable to comply. ${offlineList(["shields"])}`);
	} else if (!ship.shields) {
		reply.push("Unable to comply. Shields are lowered.");
	} else {
		vessels.forEach(vessel => {
			vessel.adapted.shields = 0;
			vessel.announced = false;
		});
		reply.push("Shield harmonics rotated.");
	}
}

// remodulate the phasers, undoing what every vessel has adapted to the ship's weapons
export function remodulateWeapons(reply: string[]): void {
	vessels.forEach(vessel => vessel.adapted.weapons = 0);
	reply.push("Phaser frequencies remodulated.");
}

onLost(clearSpace);
onConnect(send => {
	send({ type: "vessels", vessels: vessels.map(vessel => view(vessel, Date.now())) });
	send({ type: "phenomena", phenomena: phenomena.map(seen) });
});
setInterval(tick, 1000);

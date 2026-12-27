import config from "../config.ts";
import { broadcast, type Value } from "../events.ts";
import { afterPushed, push } from "../narrate.ts";
import type { Wormhole } from "../starmap.ts";
import { state } from "../state.ts";
import { hit, offlineList, onlineSaid, recharge, shielded, type Build, type Outcome, type Part } from "./damage.ts";
import { currentCourse, currentTransit, dockedStation, launch, online, orbitedPlanet, repairing, ship, weaponsReady, type Loss, type Repairs } from "./model.ts";
import { contactRange, dockedAt, exposure, halt, laidInCourse, location, whereNow } from "./navigation.ts";
import { setMissionScene, update } from "./view.ts";

// anything waiting on the ship being lost, such as a mission
const lost: ((how: Loss) => void)[] = [];
let vented = 0;

// the decks, as said: "deck 3", or "decks 2 and 3"
export function decks(list: number[]): string {
	return list.length === 1 ? `deck ${list[0]}` : `decks ${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

// how the ship is built, as its hits are worked out
export function shipBuild(): Build {
	return {
		capacity: config.ship.shieldCapacity,
		recharge: config.ship.shieldRecharge,
		delay: config.ship.shieldDelay,
		strength: config.ship.hullStrength,
		plating: config.ship.plating,
		integrity: config.ship.integrityProtection,
		failure: config.ship.failureChance,
		decks: config.ship.decks.length
	};
}

// whether the ship is damaged: a weakened hull, worn plating, an open breach or a part knocked out
export function damaged(): boolean {
	return ship.hull < 100 || ship.plating < 100 || ship.breaches.length > 0 || ship.offline.length > 0;
}

// the damage as said: the hull, the plating when it is worn, the breaches, the parts knocked out, the weapons when the hull is too weak
// for them, and repairs under way or waiting on the breaches
export function damageReport(): string {
	const plating = ship.plating < 100 ? ` Hull plating at ${Math.round(ship.plating)} percent.` : "",
			breaches = ship.breaches.length ? ` Hull breach${ship.breaches.length === 1 ? "" : "es"} on ${decks(ship.breaches)}.` : "",
			offline = ship.offline.length ? ` ${offlineList(ship.offline)}` : "",
			weak = online("weapons") && !weaponsReady() ? " Weapons are offline." : "",
			repairs = repairing() ? " Repair crews are at work." : ship.repairs.state !== "none" ? " Repairs will resume once the breaches are sealed." : "";
	return !damaged() ? "Hull integrity at 100 percent. All systems are operational." : `Hull integrity at ${Math.round(ship.hull)} percent.${plating}${breaches}${offline}${weak}${repairs}`;
}

// the shields as said: offline, lowered, or raised and how much of their energy they hold
function shieldState(): string {
	return !online("shields") ? offlineList(["shields"]) : ship.shields ? `Shields are raised, at ${Math.round(ship.charge / config.ship.shieldCapacity * 100)} percent.` : "Shields are lowered.";
}

// the ship's status, as said: the alert condition, where it is and how fast it is going, any course laid in, the shields and weapons,
// and the damage
export function shipStatus(): string {
	const at = ship.at.state,
			laid = at === "underway" ? null : laidInCourse();
	return [
		`Condition ${state.condition === "normal" ? "green" : state.condition}.`,
		location(),
		at === "underway" || at === "orbit" || at === "docked" ? "" : "All stop.",
		laid ? `A course is laid in for ${laid.to}, not yet engaged.` : "",
		shieldState(),
		ship.integrity ? "Power is diverted to the structural integrity field." : "",
		weaponsReady() ? "Weapons are ready." : "",
		damageReport()
	].filter(Boolean).join(" ");
}

// whether the ship is docked at a starbase or shipyard, whose crews repair it quickly
function atStarbase(): boolean {
	const dock = dockedAt();
	return dock !== null && dock.station.kind !== "station";
}

// the wormhole whose forces are on the ship, and for how many seconds they have been
let exposed: { wormhole: Wormhole | null; seconds: number } = { wormhole: null, seconds: 0 };

// repairs begin, pass between the ship's crews and a starbase's, or end: a starbase's crews seal every breach as they take over
export function repairsTo(next: Repairs): void {
	ship.repairs = next;
	ship.breaches = next.state === "starbase" ? [] : ship.breaches;
	update();
}

// once a second: the shields recharge, a wormhole's forces strike the ship as often as they do, a starbase takes over repairs when the
// ship docks damaged and hands them back when it leaves, open breaches vent atmosphere and weaken the hull, and repairs go on while
// every breach is sealed
function tick(): void {
	const starbase = atStarbase(),
			repairs = ship.repairs,
			wormhole = exposure(),
			before = ship.charge;
	recharge(ship, shipBuild(), Date.now());
	if (ship.charge !== before) {
		update();
	}
	exposed = { wormhole, seconds: wormhole === exposed.wormhole ? exposed.seconds + 1 : 1 };
	if (wormhole?.damage && exposed.seconds % wormhole.damage.every === 0) {
		hitShip(wormhole.damage.power);
	}
	if (starbase && damaged() && repairs.state !== "starbase") {
		repairsTo({ state: "starbase", restoring: repairs.state === "crews" ? repairs.restoring : 0 });
		push(`${dockedStation()} repair crews are at work.`);
	} else if (!starbase && repairs.state === "starbase") {
		repairsTo({ state: "crews", restoring: repairs.restoring });
	}
	vented = ship.breaches.length ? vented + 1 : 0;
	if (vented && vented % config.ship.ventSeconds === 0) {
		setHull(ship.hull - config.ship.ventDamage);
	}
	if (ship.repairs.state !== "none" && !ship.breaches.length) {
		repair(ship.repairs);
	}
}

// a second of repairs, a starbase's faster than the ship's crews, restoring the hull and its plating, and the parts knocked out one at
// a time, which the computer announces, until the ship is whole
function repair(repairs: Exclude<Repairs, { state: "none" }>): void {
	const starbase = repairs.state === "starbase",
			rate = starbase ? config.ship.dockRepairRate : config.ship.repairRate,
			part = ship.offline[0],
			restoring = part ? repairs.restoring + (starbase ? 2 : 1) : 0,
			restored = part !== undefined && restoring >= config.ship.systemRepairSeconds;
	ship.hull = Math.min(100, ship.hull + rate);
	ship.plating = Math.min(100, ship.plating + rate);
	ship.offline = restored ? ship.offline.slice(1) : ship.offline;
	if (restored) {
		push(onlineSaid(part));
	}
	if (!damaged()) {
		repairsTo({ state: "none" });
		push("Repairs are complete. All systems are operational.");
	} else {
		repairsTo({ state: repairs.state, restoring: restored ? 0 : restoring });
	}
}

// the hull integrity as it falls, with warnings as it weakens, and the ship is lost when it fails
function warnHull(before: number): void {
	if (ship.hull <= 0) {
		push("Warning: hull failure.");
		loseShip("destroyed");
	} else if (before >= 25 && ship.hull < 25) {
		push("Warning: hull integrity critical.");
	} else if (before >= 50 && ship.hull < 50) {
		push(`Warning: hull integrity at ${Math.round(ship.hull)} percent.`);
	}
}

// the hull weakens or is restored, with warnings as it weakens, and the ship is lost when it fails
function setHull(value: number): void {
	const before = ship.hull;
	ship.hull = Math.min(100, Math.max(0, value));
	warnHull(before);
	update();
}

// what a part knocked out does at once: without warp drive or impulse engines the ship stops, unless something is drawing it in,
// without the shield generator the shields fall, and without the structural integrity field its power is lost
function knockedOut(part: Part): string {
	const course = currentCourse(),
			stops = course !== null && !course.pulled && ((part === "warp" && course.warp > 0) || (part === "impulse" && course.warp === 0));
	if (stops) {
		halt();
	}
	if (part === "shields") {
		ship.shields = false;
	}
	if (part === "integrity") {
		ship.integrity = false;
	}
	return [`Warning: ${offlineList([part]).toLowerCase()}`, stops && part === "warp" ? "Dropping out of warp." : stops ? "All stop." : "", part === "shields" ? "Shields are down." : ""].filter(Boolean).join(" ");
}

// the ship is hit with so much energy, a share of it passing through the shields: they take what they can, and the computer warns as
// they empty, as the hull is breached or a part knocked out, and as the hull weakens
export function hitShip(power: number, bypass = 0): Outcome {
	const before = ship.hull,
			outcome = hit(ship, shipBuild(), power, Date.now(), bypass);
	if (outcome.emptied) {
		push("Warning: shields have failed.");
	}
	if (outcome.breached) {
		push(`Hull breach on deck ${outcome.breached}.`);
	}
	if (outcome.failed) {
		push(knockedOut(outcome.failed));
	}
	warnHull(before);
	update();
	return outcome;
}

// the ship is lost, destroyed or captured, where it is: anything waiting on it hears first, and the interface shows the loss after what
// is being said, until a new ship is commissioned
export function loseShip(how: Loss): void {
	halt();
	ship.hull = how === "destroyed" ? 0 : ship.hull;
	ship.lost = how;
	lost.forEach(handler => handler(how));
	update();
	afterPushed(() => broadcast({ type: "lost", how }));
}

// Starfleet commissions a new ship where the config says, in place of the one lost, with nothing venting or exposed to a wormhole
export function restartShip(): void {
	Object.assign(ship, launch());
	vented = 0;
	exposed = { wormhole: null, seconds: 0 };
	setMissionScene(null);
}

// run something when the ship is lost, such as failing a mission
export function onLost(handler: (how: Loss) => void): void {
	lost.push(handler);
}

// the ship as a mission sees it: values it can test, such as the contact it is approaching, how far the nearest contact is, or the
// wormhole it is passing through
export function shipValues(): Record<string, Value> {
	const course = currentCourse();
	return {
		hull: ship.hull,
		shields: shielded(ship),
		charge: ship.charge,
		plating: ship.plating,
		integrity: ship.integrity,
		weapons: weaponsReady(),
		breaches: ship.breaches.length,
		repairing: repairing(),
		warp: course?.warp ?? 0,
		system: whereNow().system ?? "",
		destination: course?.system ?? "",
		approaching: course?.contact ?? "",
		range: contactRange(),
		pulled: course?.pulled ? course.wormhole! : "",
		transit: currentTransit()?.wormhole ?? "",
		orbit: orbitedPlanet() ?? "",
		docked: dockedStation() ?? ""
	};
}

// the ship's second goes on until it is lost, as a lost ship neither recharges, vents nor is repaired
setInterval(() => {
	if (!ship.lost) {
		tick();
	}
}, 1000);

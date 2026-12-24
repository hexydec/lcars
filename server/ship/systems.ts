import { receive } from "../comms.ts";
import config from "../config.ts";
import { broadcast, type Value } from "../events.ts";
import { afterPushed, push } from "../narrate.ts";
import { findSystem } from "../starmap.ts";
import { state } from "../state.ts";
import { launch, ship, weaponsReady } from "./model.ts";
import { contactRange, halt, laidInCourse, location } from "./navigation.ts";
import { setMissionScene, update } from "./view.ts";

// anything waiting on the ship being lost, such as a mission
const destroyed: (() => void)[] = [];
let vented = 0;

// the decks, as said: "deck 3", or "decks 2 and 3"
export function decks(list: number[]): string {
	return list.length === 1 ? `deck ${list[0]}` : `decks ${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

export function damageReport(): string {
	const breaches = ship.breaches.length ? ` Hull breach${ship.breaches.length === 1 ? "" : "es"} on ${decks(ship.breaches)}.` : "";
	const weapons = weaponsReady() ? "" : " Weapons are offline.";
	const repairs = ship.repairing ? " Repair crews are at work." : "";
	return ship.hull >= 100 && !breaches && !weapons ? "Hull integrity at 100 percent. All systems are operational." : `Hull integrity at ${Math.round(ship.hull)} percent.${breaches}${weapons}${repairs}`;
}

// the ship's status, as said: the alert condition, where it is and how fast it is going, any course laid in, the shields and weapons,
// and the damage
export function shipStatus(): string {
	const laid = ship.course ? null : laidInCourse();
	return [
		`Condition ${state.condition === "normal" ? "green" : state.condition}.`,
		location(),
		ship.course || ship.orbit || ship.docked ? "" : "All stop.",
		laid ? `A course is laid in for ${laid.to}, not yet engaged.` : "",
		`Shields are ${ship.shields ? "raised" : "lowered"}.`,
		weaponsReady() ? "Weapons are ready." : "",
		damageReport()
	].filter(Boolean).join(" ");
}

// whether the ship is docked at a starbase or shipyard, whose crews repair it quickly
function atStarbase(): boolean {
	const station = ship.system ? findSystem(ship.system)?.stations?.find(item => item.name === ship.docked) : undefined;
	return station !== undefined && station.kind !== "station";
}

// once a second: open breaches vent atmosphere and weaken the hull, a starbase takes over repairs when the ship docks damaged,
// and repairs go on until the ship is whole, which the computer announces
function tick(): void {
	const starbase = atStarbase();
	vented = ship.breaches.length ? vented + 1 : 0;
	if (vented && vented % config.ship.ventSeconds === 0) {
		setHull(ship.hull - config.ship.ventDamage);
	}
	if (starbase && !ship.repairing && (ship.hull < 100 || ship.breaches.length || !ship.weapons)) {
		ship.breaches = [];
		ship.repairing = true;
		push(`${ship.docked} repair crews are at work.`);
		update();
	}
	if (ship.repairing && !ship.breaches.length) {
		ship.hull = Math.min(100, ship.hull + (starbase ? config.ship.dockRepairRate : config.ship.repairRate));
		if (ship.hull >= 100) {
			ship.repairing = false;
			ship.weapons = true;
			push("Repairs are complete. All systems are operational.");
		}
		update();
	}
}

// the hull weakens or is restored, with warnings as it weakens, and the ship is lost when it fails
function setHull(value: number): void {
	const before = ship.hull;
	ship.hull = Math.min(100, Math.max(0, value));
	if (ship.hull <= 0) {
		push("Warning: hull failure.");
		destroyShip();
	} else if (before >= 25 && ship.hull < 25) {
		push("Warning: hull integrity critical.");
	} else if (before >= 50 && ship.hull < 50) {
		push(`Warning: hull integrity at ${Math.round(ship.hull)} percent.`);
	}
	update();
}

// the ship is lost: anything waiting on it hears first, the viewer goes dead after what is being said,
// and Starfleet commissions a new ship where the config says
export function destroyShip(): void {
	ship.hull = 0;
	update();
	destroyed.forEach(handler => handler());
	afterPushed(() => broadcast({ type: "destruct", remaining: null, detonated: true }));
	halt();
	Object.assign(ship, launch());
	setMissionScene(null);
	afterPushed(() => receive("Starfleet Command", `Captain, your ship has been lost. A replacement has been commissioned, and is waiting for you at ${config.ship.start}.`, "admiral"));
}

// run something when the ship is lost, such as failing a mission
export function onDestroyed(handler: () => void): void {
	destroyed.push(handler);
}

// the ship as a mission sees it: values it can test, such as the contact it is approaching, how far the nearest contact is, or the
// wormhole it is passing through, of which it can change the hull, shields and weapons
export function shipValues(): Record<string, Value> {
	return {
		hull: ship.hull,
		shields: ship.shields,
		weapons: weaponsReady(),
		breaches: ship.breaches.length,
		repairing: ship.repairing,
		warp: ship.course?.warp ?? 0,
		system: ship.system ?? "",
		destination: ship.course?.system ?? "",
		approaching: ship.course?.contact ?? "",
		range: contactRange(),
		pulled: ship.course?.pulled ? ship.course.wormhole! : "",
		transit: ship.transit?.wormhole ?? "",
		orbit: ship.orbit ?? "",
		docked: ship.docked ?? ""
	};
}

export function setShipValue(name: string, value: Value): void {
	if (name === "hull") {
		setHull(Number(value));
	} else if (name === "shields") {
		ship.shields = value === true;
	} else if (name === "weapons") {
		ship.weapons = value === true;
	}
	update();
}

// a hull breach opens on a deck that has none, which the computer announces
export function openBreach(): void {
	const intact = Array.from({ length: config.ship.decks.length },(_, i) => i + 1).filter(deck => !ship.breaches.includes(deck));
	if (intact.length) {
		const deck = intact[Math.floor(Math.random() * intact.length)];
		ship.breaches = [...ship.breaches, deck].sort();
		push(`Hull breach on deck ${deck}.`);
		update();
	}
}

setInterval(tick, 1000);

import { speedName } from "../shared/spoken.ts";
import type { Ship } from "./api.ts";
import { order } from "./conversation.ts";
import { showJourney } from "./journey.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { display, shown } from "./panels.ts";
import { shieldLevel } from "./schematic.ts";
import { chirp } from "./sounds.ts";
import { updateChart } from "./starchart.ts";
import { hit, viewShip } from "./viewscreen.ts";

const dom = {
	title: element(".lcars__title"),
	speed: element(".lcars__speed"),
	shields: element<HTMLButtonElement>(".lcars__shields"),
	weapons: element(".lcars__weapons"),
	operational: element(".lcars__operational")
};

// the ship as last shown
let ship: Ship | null = null;

// the ship's name, and its speed, shields and the energy they hold, weapons and how operational it is, from 0 to 100 percent, in the
// top bar, with what is wrong with it on hover
function showStatus(next: Ship): void {
	const hull = Math.max(0, Math.round(next.hull)),
			charge = Math.round(next.charge),
			offline = next.parts.filter(part => part.status !== "online").map(part => part.name);
	dom.title.textContent = next.name;
	dom.speed.textContent = next.course ? speedName(next.course.warp, next.course.impulse) : "All stop";
	dom.shields.textContent = next.shields ? `Shields ${charge}%` : "Shields down";
	dom.shields.dataset.level = shieldLevel(next.shields, charge);
	dom.weapons.textContent = next.weapons ? "Weapons ready" : "Weapons offline";
	dom.weapons.dataset.level = next.weapons ? "good" : "bad";
	dom.operational.textContent = `Operational ${hull}%`;
	dom.operational.dataset.level = hull === 100 && !offline.length ? "good" : hull >= 50 ? "fair" : "bad";
	dom.operational.title = [
		next.plating < 100 ? `Hull plating ${Math.round(next.plating)}%` : "",
		next.breaches.length ? `Hull breach on deck ${next.breaches.join(", ")}` : "",
		offline.length ? `Offline: ${offline.join(", ")}` : "",
		next.integrity ? "Structural integrity field at maximum" : "",
		next.repairing ? "Repairs under way" : ""
	].filter(Boolean).join(". ");
}

// the ship is hit: the viewer shakes, and the shields take it, or the hull does and the damage alarm sounds
async function struck(shielded: boolean): Promise<void> {
	hit(shielded);
	if (shielded) {
		await chirp("shieldHit");
	} else {
		await chirp("hullHit");
		await chirp("damageAlarm");
	}
}

// show the ship's status, view and position, sounding a hit as it is struck, on the shields when they took it all, unless its hull
// failed; the viewscreen shows while the viewer is on, from the start, and turning it off shows the log, unless the interface is locked
function showShip(next: Ship): void {
	const first = ship === null;
	const turned = shown() !== "destruct" && (first || next.screen.on !== ship!.screen.on);
	if (ship && next.struck !== ship.struck && next.hull > 0) {
		struck(next.hull >= ship.hull);
	}
	ship = next;
	showStatus(next);
	updateChart(next);
	viewShip(next);
	showJourney(next);
	if (turned && next.screen.on) {
		display("viewscreen");
	} else if (turned && (first || shown() === "viewscreen")) {
		display("log");
	}
}

on("ship", event => showShip(event.ship));

// the shields in the top bar raise or lower them, as the order would
dom.shields.addEventListener("click", () => {
	if (ship) {
		order(ship.shields ? "lower shields" : "raise shields");
	}
});

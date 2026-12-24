import { speedName } from "../shared/spoken.ts";
import type { Ship } from "./api.ts";
import { order } from "./conversation.ts";
import { showJourney } from "./journey.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { display, shown } from "./panels.ts";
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

// the ship as last shown, and a lost ship's replacement, held back until the viewer goes dead
let ship: Ship | null = null;
let replacement: Ship | null = null;

// the ship's name, and its speed, shields, weapons and how operational it is, from 0 to 100 percent, in the top bar
function showStatus(next: Ship): void {
	const hull = Math.max(0, Math.round(next.hull));
	dom.title.textContent = next.name;
	dom.speed.textContent = next.course ? speedName(next.course.warp, next.course.impulse) : "All stop";
	dom.shields.textContent = next.shields ? "Shields up" : "Shields down";
	dom.shields.dataset.level = next.shields ? "good" : "off";
	dom.weapons.textContent = next.weapons ? "Weapons ready" : "Weapons offline";
	dom.weapons.dataset.level = next.weapons ? "good" : "bad";
	dom.operational.textContent = `Operational ${hull}%`;
	dom.operational.dataset.level = hull === 100 ? "good" : hull >= 50 ? "fair" : "bad";
	dom.operational.title = [
		next.breaches.length ? `Hull breach on deck ${next.breaches.join(", ")}` : "",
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

// show the ship's status, view and position, sounding a hit when its hull integrity falls short of failing; the viewscreen shows
// while the viewer is on, from the start, and turning it off shows the log, unless the interface is locked
function showShip(next: Ship): void {
	const first = ship === null;
	const turned = shown() !== "destruct" && (first || next.screen.on !== ship!.screen.on);
	if (ship && next.hull < ship.hull && next.hull > 0) {
		struck(next.shields);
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

// show the lost ship's replacement, once the viewer has gone dead
export function showReplacement(): void {
	if (replacement) {
		showShip(replacement);
		replacement = null;
	}
}

// a lost ship's replacement waits until the detonation is shown
on("ship", event => {
	if (ship?.hull === 0) {
		replacement = event.ship;
	} else {
		showShip(event.ship);
	}
});

// the shields in the top bar raise or lower them, as the order would
dom.shields.addEventListener("click", () => {
	if (ship) {
		order(ship.shields ? "lower shields" : "raise shields");
	}
});

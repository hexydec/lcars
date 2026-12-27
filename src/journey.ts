import { along, timed } from "../shared/motion.ts";
import { shipTime, speedName } from "../shared/spoken.ts";
import type { Ship } from "./api.ts";
import { order } from "./conversation.ts";
import { element } from "./dom.ts";

// the journey in the top row: where it begins, the ship along the way to where it is bound, its speed, and how long it is until it
// arrives, in ship time at warp and real time at impulse; a course laid in waits at the start with a button to engage it, and a journey under way moves along as the
// main viewer does

const dom = {
	journey: element(".lcars__journey"),
	from: element(".lcars__journey-from"),
	done: element(".lcars__journey-done"),
	ship: element(".lcars__journey-ship"),
	to: element(".lcars__journey-to"),
	speed: element(".lcars__journey-speed"),
	eta: element(".lcars__journey-eta"),
	engage: element<HTMLButtonElement>(".lcars__journey-engage")
};

let shown: Ship | null = null;
let received = 0;
let timer = 0;

// put the ship a share of the way along
function moveTo(done: number): void {
	dom.done.style.width = `${done * 100}%`;
	dom.ship.style.left = `${done * 100}%`;
}

// how long until arrival, from the real seconds left of the leg under way and of a leg at impulse after it: at warp as ship time, a
// day for each of the ship's days, and at impulse as it is
function arrival(warp: number, leg: number, after: number): string {
	return leg + after > 0 ? `ETA ${shipTime((warp ? leg / shown!.day * 24 : leg / 3600) + after / 3600)}` : "Arriving";
}

// move the ship along the way, as far as it is along the leg under way, and count down to its arrival at the end of the journey, after
// any leg still to come
function tick(): void {
	const course = shown!.course!;
	const now = performance.now() / 1000;
	moveTo(Math.min(1, course.done + course.share * along(timed(course, received), now)));
	dom.eta.textContent = arrival(course.warp, course.arrives / 1000 - (now - received), course.after / 1000);
}

// show the course laid in, waiting to be engaged, or else the journey under way, as the computer core sends the ship, or hide it at rest
export function showJourney(next: Ship): void {
	const { laidIn, course } = next;
	shown = next;
	received = performance.now() / 1000;
	clearInterval(timer);
	dom.journey.hidden = !laidIn && !course;
	dom.engage.hidden = !laidIn;
	if (laidIn) {
		dom.from.textContent = laidIn.leaving;
		dom.to.textContent = laidIn.to;
		dom.speed.textContent = speedName(laidIn.warp, laidIn.impulse);
		dom.eta.textContent = laidIn.takes === null ? "Beyond impulse range" : arrival(laidIn.warp, laidIn.takes / 1000, laidIn.after / 1000);
		moveTo(0);
	} else if (course) {
		dom.from.textContent = course.leaving;
		dom.to.textContent = course.to;
		dom.speed.textContent = speedName(course.warp, course.impulse);
		tick();
		timer = window.setInterval(tick, 200);
	}
}

// the engage button engages the course laid in, as the order would
dom.engage.addEventListener("click", () => order("engage"));

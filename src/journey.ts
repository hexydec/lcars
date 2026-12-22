import { along, timed } from "../shared/motion.ts";
import { shipTime, speedName } from "../shared/spoken.ts";
import type { Ship } from "./api.ts";
import { element } from "./dom.ts";

// the journey under way, in the top row: where it began, the ship along the way to where it is bound, as the main viewer moves, its
// speed, and how long it is until it arrives, in ship time

const dom = {
	journey: element(".lcars__journey"),
	from: element(".lcars__journey-from"),
	done: element(".lcars__journey-done"),
	ship: element(".lcars__journey-ship"),
	to: element(".lcars__journey-to"),
	speed: element(".lcars__journey-speed"),
	eta: element(".lcars__journey-eta")
};

let shown: Ship | null = null;
let received = 0;
let timer = 0;

// move the ship along the way, as far as it is along the leg under way, and count down to its arrival at the end of the journey, after
// any leg still to come
function tick(): void {
	const course = shown!.course!;
	const now = performance.now() / 1000;
	const done = Math.min(1, course.done + course.share * along(timed(course, received), now));
	const left = (course.arrives + course.after) / 1000 - (now - received);
	dom.done.style.width = `${done * 100}%`;
	dom.ship.style.left = `${done * 100}%`;
	dom.eta.textContent = left > 0 ? `Arrival in ${shipTime(left / shown!.day * 24)}` : "Arriving";
}

// show the journey as the computer core sends the ship, or hide it at rest
export function showJourney(next: Ship): void {
	shown = next;
	received = performance.now() / 1000;
	clearInterval(timer);
	dom.journey.hidden = !next.course;
	if (next.course) {
		dom.from.textContent = next.course.leaving;
		dom.to.textContent = next.course.to;
		dom.speed.textContent = speedName(next.course.warp, next.course.impulse);
		tick();
		timer = window.setInterval(tick, 200);
	}
}

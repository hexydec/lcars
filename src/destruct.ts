import { afterNarration } from "./conversation.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { display, register } from "./panels.ts";
import { showReplacement } from "./ship.ts";

const time = element(".lcars__destruct-time");
const detonation = element(".lcars__detonation");

// the controls locked while the sequence runs: the panels, the log, answering hails, the alert, the shields, help and setup
const locked = document.querySelectorAll<HTMLButtonElement>(".lcars__sidebar [data-action], [data-action=clear], [data-action=answer], [data-action=alert], [data-action=shields], [data-action=help], [data-action=setup]");

let countdown = 0;
let active = false;

// the time left before the warp core overloads, as minutes and seconds
function showTime(milliseconds: number): void {
	const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
	time.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

// lock the interface to the countdown, or release it
function lock(on: boolean): void {
	active = on;
	if (on) {
		document.body.dataset.destruct = "";
	} else {
		delete document.body.dataset.destruct;
	}
	locked.forEach(button => button.disabled = on);
	display(on ? "destruct" : "viewscreen");
}

// the countdown starts or ends, and when the warp core overloads the screen goes dead for a while after what is being said,
// before the replacement ship is shown
on("destruct", ({ remaining, detonated }) => {
	clearInterval(countdown);
	if (remaining !== null) {
		const ends = Date.now() + remaining;
		showTime(remaining);
		countdown = window.setInterval(() => showTime(ends - Date.now()), 250);
	}
	if ((remaining !== null) !== active) {
		lock(remaining !== null);
	}
	if (detonated) {
		afterNarration(() => {
			detonation.hidden = false;
			setTimeout(() => detonation.hidden = true, 15000);
			showReplacement();
		});
	}
});

register("destruct", element(".lcars__panel--destruct"), null);

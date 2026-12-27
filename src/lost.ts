import { afterNarration, order } from "./conversation.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { chirp } from "./sounds.ts";

// the screen once the ship is lost: destroyed, a full screen explosion fading to black, or captured, straight to black, then a note
// saying what became of it and a button to take command of a new ship

const dom = {
	lost: element(".lcars__lost"),
	blast: element(".lcars__lost-blast"),
	note: element(".lcars__lost-note"),
	title: element(".lcars__lost-title"),
	text: element(".lcars__lost-text"),
	restart: element<HTMLButtonElement>(".lcars__lost-restart")
};

// how long the explosion lasts before the note shows, in milliseconds
const blastFor = 4000;

// the screen: waiting for the ship as the page opens, clear, the ship lost while what is being said about it is said, exploding until
// the note shows, or the note saying what became of it
type Lost =
	| { state: "opening" }
	| { state: "clear" }
	| { state: "losing"; how: "destroyed" | "captured" }
	| { state: "exploding"; timer: number }
	| { state: "note"; how: "destroyed" | "captured" };

// the ship's name, as last sent, and the screen
let name = "",
		lost: Lost = { state: "opening" };

// the one place the screen changes: the explosion stopped as it ends, sounding as it starts, and the note saying what became of the ship
function change(next: Lost): void {
	if (lost.state === "exploding") {
		clearTimeout(lost.timer);
	}
	lost = next;
	dom.lost.hidden = next.state !== "exploding" && next.state !== "note";
	dom.blast.hidden = next.state !== "exploding";
	dom.note.hidden = next.state !== "note";
	if (next.state === "exploding") {
		chirp("hullHit");
		setTimeout(() => chirp("hullHit"), 300);
	} else if (next.state === "note") {
		dom.title.textContent = next.how === "destroyed" ? "Ship destroyed" : "Ship captured";
		dom.text.textContent = next.how === "destroyed" ? `The ${name} has been destroyed.` : `The ${name} has been boarded and captured.`;
		dom.restart.focus();
	}
}

// the ship as the computer core sends it: lost already as the page opens shows the note at once, and a new ship clears the screen
on("ship", ({ ship }) => {
	name = ship.name;
	if (lost.state === "opening" && ship.lost) {
		change({ state: "note", how: ship.lost });
	} else if (!ship.lost && lost.state !== "clear") {
		change({ state: "clear" });
	}
});

// the ship is lost, once what is being said about it has been said, unless a new ship came first: it explodes when destroyed, or the
// note shows when captured
on("lost", ({ how }) => {
	const losing: Lost = { state: "losing", how };
	change(losing);
	afterNarration(() => {
		if (lost === losing && how === "destroyed") {
			change({ state: "exploding", timer: window.setTimeout(() => change({ state: "note", how: "destroyed" }), blastFor) });
		} else if (lost === losing) {
			change({ state: "note", how });
		}
	});
});

// the Restart button takes command of a new ship, as saying it does
dom.restart.addEventListener("click", () => {
	chirp("screen");
	order("restart");
});

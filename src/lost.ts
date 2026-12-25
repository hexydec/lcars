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

// the ship's name, as last sent, and whether it has been sent yet, as a ship already lost when the page opens goes straight to the note
let name = "";
let first = true;
let blasting = 0;

// the note saying what became of the ship, on a blank screen
function showNote(how: "destroyed" | "captured"): void {
	dom.lost.hidden = false;
	dom.blast.hidden = true;
	dom.note.hidden = false;
	dom.title.textContent = how === "destroyed" ? "Ship destroyed" : "Ship captured";
	dom.text.textContent = how === "destroyed" ? `The ${name} has been destroyed.` : `The ${name} has been boarded and captured.`;
	dom.restart.focus();
}

// the ship explodes across the whole screen, with the sound of it, before the note shows
function explode(): void {
	dom.lost.hidden = false;
	dom.note.hidden = true;
	dom.blast.hidden = false;
	chirp("hullHit");
	setTimeout(() => chirp("hullHit"), 300);
	clearTimeout(blasting);
	blasting = window.setTimeout(() => showNote("destroyed"), blastFor);
}

// the ship as the computer core sends it: lost already as the page opens shows the note at once, and a new ship clears the screen
on("ship", ({ ship }) => {
	name = ship.name;
	if (first && ship.lost) {
		showNote(ship.lost);
	} else if (!ship.lost) {
		clearTimeout(blasting);
		dom.lost.hidden = true;
	}
	first = false;
});

// the ship is lost, once what is being said about it has been said: it explodes when destroyed, or the note shows when captured
on("lost", ({ how }) => afterNarration(() => {
	if (how === "destroyed") {
		explode();
	} else {
		showNote(how);
	}
}));

// the Restart button takes command of a new ship, as saying it does
dom.restart.addEventListener("click", () => {
	chirp("screen");
	order("restart");
});

import type { Condition } from "./api.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { chirp, loop } from "./sounds.ts";

const labels: Record<Condition, string> = { normal: "", yellow: "Yellow alert", red: "Red alert", blue: "Blue alert" };
const bar = element(".lcars__condition");

// the red alert klaxon while it sounds, and whether the first condition, given on connecting, has been shown
let stopKlaxon = () => {};
let connected = false;

// recolour the interface for the alert condition, sounding it, except for the condition given on connecting
on("condition", ({ condition }) => {
	document.body.dataset.condition = condition;
	bar.textContent = labels[condition];
	stopKlaxon();
	if (connected && condition === "red") {
		stopKlaxon = loop("redAlert", 4);
	} else if (connected && condition === "yellow") {
		chirp("yellowAlert");
	} else if (connected && condition === "blue") {
		chirp("blueAlert");
	}
	connected = true;
});

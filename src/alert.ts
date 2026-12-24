import { order } from "./conversation.ts";
import { on } from "./events.ts";
import { chirp, loop } from "./sounds.ts";

const buttons = document.querySelectorAll<HTMLButtonElement>(".lcars__alert");

// the order each of the alert buttons gives
const orders: Record<string, string> = { normal: "stand down", yellow: "yellow alert", red: "red alert" };

// the red alert klaxon while it sounds, and whether the first condition, given on connecting, has been shown
let stopKlaxon = () => {},
		connected = false;

// recolour the interface for the alert condition, marking its button, and sounding it, except for the condition given on connecting
on("condition", event => {
	const condition = event.condition;
	document.body.dataset.condition = condition;
	buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.condition === condition)));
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

// an alert button gives its order, as said
buttons.forEach(button => button.addEventListener("click", () => {
	order(orders[button.dataset.condition!]);
}));

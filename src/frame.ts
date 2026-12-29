import { store, stored } from "../core/store.ts";
import { element } from "./dom.ts";

// the frame round the main panel, all but the top bar hidden to give the main panel the whole screen, such as on a phone, and kept as
// chosen for later visits
const button = element<HTMLButtonElement>("[data-action=frame]");

function showFrame(expanded: boolean): void {
	document.body.toggleAttribute("data-expanded", expanded);
	button.setAttribute("aria-pressed", String(expanded));
}

showFrame(stored("expanded", false));
button.addEventListener("click", () => {
	const expanded = !document.body.hasAttribute("data-expanded");
	store("expanded", expanded);
	showFrame(expanded);
});

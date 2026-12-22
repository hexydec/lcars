import { element } from "./dom.ts";
import { on } from "./events.ts";

const title = element(".lcars__mission");

// show the mission under way in the top bar, or hide it when there is none
on("mission", event => {
	title.hidden = event.title === null;
	title.textContent = event.title === null ? "" : `Mission: ${event.title}`;
});

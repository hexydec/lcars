import { missionList, type MissionInfo } from "./api.ts";
import { order } from "./conversation.ts";
import { element, make, pill } from "./dom.ts";
import { on } from "./events.ts";
import { register } from "./panels.ts";

const title = element(".lcars__mission"),
		list = element<HTMLOListElement>(".lcars__missions");

// the missions there are, once loaded, and the one under way, if any
let missions: MissionInfo[] = [],
		running: string | null = null;

// list the missions: the one under way with its orders and a way to abort it, and the others to begin while none is
function draw(): void {
	list.replaceChildren(...missions.map(mission => {
		const item = make("li", "lcars__mission-item"),
				heading = make("h2", "lcars__mission-title", mission.title),
				about = make("p", "lcars__mission-about", mission.description),
				actions = make("div", "lcars__mission-actions"),
				current = mission.title === running;
		item.dataset.running = String(current);
		if (current) {
			actions.append(pill("Orders", "lcars__pill--lilac", () => order("what are our orders")), pill("Abort", "lcars__pill--red", () => order("abort mission")));
		} else {
			const begin = pill("Begin", "lcars__pill--blue", () => order(`begin mission ${mission.title}`));
			begin.disabled = running !== null;
			actions.append(begin);
		}
		item.append(heading, about, actions);
		return item;
	}));
}

// show the mission under way in the top bar, or hide it when there is none, and mark it in the list
on("mission", event => {
	running = event.title;
	title.hidden = event.title === null;
	title.textContent = event.title === null ? "" : `Mission: ${event.title}`;
	draw();
});

// the missions panel, loading the list afresh each time it is shown
register("missions", element(".lcars__panel--missions"), element<HTMLButtonElement>("[data-action=missions]"), visible => {
	if (visible) {
		missionList().then(found => {
			missions = found;
			draw();
		});
	}
});

import { on } from "./events.ts";

// what the main area can show; the viewer fills it in place of a panel
export type PanelName = "log" | "credits" | "chart" | "viewscreen" | "missions" | "destruct" | "setup" | "help" | "ship";

// a panel: its element, if it has one, the sidebar button that shows it, if any, and what to do as it is shown or hidden
type Panel = { element: HTMLElement | null; button: HTMLButtonElement | null; show: (visible: boolean) => void };

const panels = new Map<PanelName, Panel>();
let current: PanelName = "viewscreen";

// add a panel to the main area, shown when its button is pressed
export function register(name: PanelName, element: HTMLElement | null, button: HTMLButtonElement | null, show: (visible: boolean) => void = () => {}): void {
	panels.set(name, { element, button, show });
	button?.addEventListener("click", () => display(name));
}

// show one panel in the main area, hiding the rest
export function display(name: PanelName): void {
	current = name;
	panels.forEach((panel, key) => {
		if (panel.element) {
			panel.element.hidden = key !== name;
		}
		panel.button?.setAttribute("aria-pressed", String(key === name));
		panel.show(key === name);
	});
}

export function shown(): PanelName {
	return current;
}

// the computer core changes the panel when asked to, such as "show the star chart"
on("panel", event => display(event.panel));

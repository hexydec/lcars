import { on } from "./events.ts";

// what the main area can show; the viewer fills it in place of a panel
export type PanelName = "log" | "credits" | "chart" | "viewscreen" | "missions" | "destruct" | "setup" | "help" | "ship";

// a panel: its element, if it has one, the sidebar button that shows it, if any, and what to do as it is shown or hidden
type Panel = { element: HTMLElement | null; button: HTMLButtonElement | null; show: (visible: boolean) => void };

const panels = new Map<PanelName, Panel>();

// the panel shown, or null until the first is, as none has been told it is shown before then
let current: PanelName | null = null;

// add a panel to the main area, shown when its button is pressed
export function register(name: PanelName, element: HTMLElement | null, button: HTMLButtonElement | null, show: (visible: boolean) => void = () => {}): void {
	panels.set(name, { element, button, show });
	button?.addEventListener("click", () => display(name));
}

// show one panel in the main area, hiding the rest, telling the one left and the one shown only when the panel changes
export function display(name: PanelName): void {
	const before = current;
	current = name;
	panels.forEach((panel, key) => {
		if (panel.element) {
			panel.element.hidden = key !== name;
		}
		panel.button?.setAttribute("aria-pressed", String(key === name));
	});
	if (before !== name) {
		if (before) {
			panels.get(before)?.show(false);
		}
		panels.get(name)?.show(true);
	}
}

export function shown(): PanelName | null {
	return current;
}

// the computer core changes the panel when asked to, such as "show the star chart"
on("panel", event => display(event.panel));

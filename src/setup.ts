import config from "../core/config.ts";
import { inMegabytes } from "../core/downloads.ts";
import { languageModelState, loadLanguageModel, unloadLanguageModel } from "../core/llm.ts";
import { languageModelSupported } from "../core/models.ts";
import { store, stored } from "../core/store.ts";
import { parseDay, stardate } from "../shared/stardate.ts";
import { loadSettings, saveSettings, type Settings } from "./api.ts";
import { drawCrew } from "./crew-manager.ts";
import { drawDecks, newRoom } from "./designer.ts";
import { element } from "./dom.ts";
import { register } from "./panels.ts";

type Page = "general" | "decks" | "crew";

// where the panel is: in the main area, or on the startup screen on a first visit, in a place given, until it is saved, then put back
// where it came from, letting what waits for it go on
type Mode =
	| { state: "panel" }
	| { state: "first"; place: HTMLElement; parent: HTMLElement; next: ChildNode | null; saved: Promise<void>; resolve: () => void };

const panel = element(".lcars__panel--setup"),
		dom = {
			form: panel.querySelector<HTMLFormElement>(".lcars__setup")!,
			save: panel.querySelector<HTMLButtonElement>(".lcars__setup-actions [type=submit]")!,
			message: panel.querySelector<HTMLElement>(".lcars__setup-message")!,
			stardate: panel.querySelector<HTMLElement>(".lcars__stardate")!,
			conversation: panel.querySelector<HTMLElement>(".lcars__setup-conversation")!,
			talking: panel.querySelector<HTMLElement>(".lcars__conversation-state")!,
			tabs: panel.querySelectorAll<HTMLButtonElement>("[data-tab]"),
			pages: panel.querySelectorAll<HTMLElement>("[data-page]")
		};

// the settings being edited, once loaded, the page of them shown, and where the panel is
let settings: Settings | null = null,
		page: Page = "general",
		mode: Mode = { state: "panel" };

function field(name: string): HTMLInputElement {
	return dom.form.elements.namedItem(name) as HTMLInputElement;
}

// show a message by the save button, in red when something went wrong
function report(text: string, failed: boolean): void {
	dom.message.textContent = text;
	dom.message.dataset.level = failed ? "bad" : "good";
}

// show one page of the settings, drawn afresh as the rooms and crew on the other pages may have changed
function showPage(name: Page): void {
	page = name;
	// conversation offered where the graphics can run it, switched on at once, the language model loaded with its progress shown, or
// switched off and freed, the choice kept for later visits, or dropped when the model can't be loaded
languageModelSupported().then(offered => dom.conversation.hidden = !offered);
field("conversation").addEventListener("change", () => {
	const on = field("conversation").checked;
	store("conversation", on);
	if (on) {
		const loading = loadLanguageModel((arrived, total) => dom.talking.textContent = inMegabytes(arrived, total));
		showConversation();
		loading.then(() => showConversation(), (error: Error) => {
			store("conversation", false);
			showConversation(`Unable to load: ${error.message}`);
		});
	} else {
		unloadLanguageModel().then(() => showConversation());
	}
});

dom.tabs.forEach(tab => tab.setAttribute("aria-pressed", String(tab.dataset.tab === name)));
	dom.pages.forEach(item => item.hidden = item.dataset.page !== name);
	if (settings && name === "decks") {
		drawDecks(settings);
	} else if (settings && name === "crew") {
		drawCrew(settings);
	}
}

// the stardate of the date the ship was built, beside it
function showStardate(): void {
	const built = parseDay(field("built").value);
	dom.stardate.textContent = built ? `Stardate ${stardate(built)}` : "";
}

// whether conversation is switched on, and the language model's state beside it, or what went wrong
function showConversation(text: string = ""): void {
	const state = languageModelState(),
			states = { unloaded: `Off, a ${config.llm.size} MB download`, loading: "Loading…", loaded: "Online", failed: "Off" };
	field("conversation").checked = stored("conversation", false);
	field("conversation").disabled = state === "loading";
	dom.talking.textContent = text || states[state];
}

// fill the form with the saved settings, the code left empty, as only its hash is kept, saying whether one is set
function fill(saved: Settings): void {
	settings = saved;
	field("name").value = saved.ship.name;
	field("built").value = saved.ship.built;
	showStardate();
	field("home").value = saved.home;
	field("code").value = "";
	field("code").placeholder = saved.coded ? "Set: enter a new one to change it" : "Not set";
	showConversation();
	showPage(page);
}

// the settings with those entered on the general page
function entered(edited: Settings): Settings {
	return {
		...edited,
		ship: {
			...edited.ship,
			name: field("name").value.trim(),
			built: field("built").value
		},
		crew: edited.crew.map(person => ({ ...person, name: person.name.trim(), rank: person.rank.trim(), bio: person.bio.trim() })),
		home: field("home").value.trim(),
		code: field("code").value.trim()
	};
}

// the one place the panel moves: put back from the startup screen once saved, letting what waits for it go on, or shown there instead
function become(next: Mode): void {
	if (mode.state === "first") {
		mode.place.hidden = true;
		panel.hidden = true;
		mode.parent.insertBefore(panel, mode.next);
		mode.resolve();
	}
	mode = next;
	dom.save.textContent = next.state === "first" ? "Done" : "Save";
	if (next.state === "first") {
		next.place.append(panel);
		next.place.hidden = false;
		panel.hidden = false;
	}
}

// load the saved settings each time the panel is shown
function load(): void {
	report("", false);
	loadSettings()
		.then(fill)
		.catch((error: Error) => report(error.message, true));
}

dom.tabs.forEach(tab => tab.addEventListener("click", () => showPage(tab.dataset.tab as Page)));
field("built").addEventListener("input", showStardate);

// add a deck at the bottom with one room, or a crew member at the end
panel.querySelector("[data-add=deck]")!.addEventListener("click", () => {
	if (settings) {
		settings.ship.decks.push({ rooms: [newRoom()] });
		drawDecks(settings);
	}
});
panel.querySelector("[data-add=person]")!.addEventListener("click", () => {
	if (settings) {
		settings.crew.push({ name: "", rank: "", bio: "", quarters: null, schedule: [] });
		drawCrew(settings);
	}
});

// save the settings, which take effect at once
dom.form.addEventListener("submit", event => {
	event.preventDefault();
	if (settings) {
		saveSettings(entered(settings))
			.then(() => mode.state === "first" ? become({ state: "panel" }) : report("Saved.", false))
			.catch((error: Error) => report(error.message, true));
	}
});

// on a first visit, the panel shown on the startup screen in a place given, filled with the defaults, until it is saved; asked again
// while it is shown, the same wait
export function setUpFirst(place: HTMLElement): Promise<void> {
	if (mode.state === "panel") {
		let resolve = () => {};
		const saved = new Promise<void>(done => resolve = done);
		become({ state: "first", place, parent: panel.parentElement!, next: panel.nextSibling, saved, resolve });
		load();
		return saved;
	}
	return mode.saved;
}

// whether the panel is shown on the startup screen, waiting to be saved
export function settingUp(): boolean {
	return mode.state === "first";
}

register("setup", panel, element<HTMLButtonElement>("[data-action=setup]"), visible => {
	if (visible) {
		load();
	}
});

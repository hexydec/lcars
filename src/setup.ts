import { parseDay, stardate } from "../shared/stardate.ts";
import { loadSettings, saveSettings, type Settings } from "./api.ts";
import { drawCrew } from "./crew-manager.ts";
import { drawDecks, newRoom } from "./designer.ts";
import { element } from "./dom.ts";
import { register } from "./panels.ts";

type Page = "general" | "decks" | "crew";

const panel = element(".lcars__panel--setup"),
		dom = {
			form: panel.querySelector<HTMLFormElement>(".lcars__setup")!,
			save: panel.querySelector<HTMLButtonElement>(".lcars__setup-actions [type=submit]")!,
			message: panel.querySelector<HTMLElement>(".lcars__setup-message")!,
			stardate: panel.querySelector<HTMLElement>(".lcars__stardate")!,
			tabs: panel.querySelectorAll<HTMLButtonElement>("[data-tab]"),
			pages: panel.querySelectorAll<HTMLElement>("[data-page]")
		};

// the settings being edited, once loaded, the page of them shown, and what to do once they are saved on the startup screen
let settings: Settings | null = null,
		page: Page = "general",
		setUp: (() => void) | null = null;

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

// fill the form with the saved settings, the code left empty, as only its hash is kept, saying whether one is set
function fill(saved: Settings): void {
	settings = saved;
	field("name").value = saved.ship.name;
	field("built").value = saved.ship.built;
	showStardate();
	field("home").value = saved.home;
	field("code").value = "";
	field("code").placeholder = saved.coded ? "Set: enter a new one to change it" : "Not set";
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

// save the settings, which take effect when the page is reloaded, or at once when set up on the startup screen
dom.form.addEventListener("submit", event => {
	event.preventDefault();
	if (settings) {
		saveSettings(entered(settings))
			.then(() => setUp ? setUp() : report("Saved. Reload to apply.", false))
			.catch((error: Error) => report(error.message, true));
	}
});

// on a first visit, the panel shown on the startup screen in a place given, filled with the defaults, until it is saved, then put back
export function setUpFirst(place: HTMLElement): Promise<void> {
	const parent = panel.parentElement!,
			next = panel.nextSibling;
	place.append(panel);
	place.hidden = false;
	panel.hidden = false;
	dom.save.textContent = "Done";
	load();
	return new Promise(resolve => {
		setUp = () => {
			setUp = null;
			place.hidden = true;
			panel.hidden = true;
			dom.save.textContent = "Save";
			parent.insertBefore(panel, next);
			resolve();
		};
	});
}

register("setup", panel, element<HTMLButtonElement>("[data-action=setup]"), visible => {
	if (visible) {
		load();
	}
});

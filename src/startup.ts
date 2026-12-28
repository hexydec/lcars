import config from "../core/config.ts";
import { inMegabytes, type Progress } from "../core/downloads.ts";
import { loadLanguageModel } from "../core/llm.ts";
import { languageModelSupported, loadEmbedder } from "../core/models.ts";
import { settingsSaved } from "../core/settings.ts";
import { loadVoice, voiceStock, voices } from "../core/speech.ts";
import { store, stored } from "../core/store.ts";
import { context } from "./audio.ts";
import { element } from "./dom.ts";
import { loadListening, supported } from "./listener.ts";
import { settingUp, setUpFirst } from "./setup.ts";

// the startup screen: what the computer downloads from Hugging Face, or reads from the browser's cache on a later visit, each shown as
// it arrives, then the computer's stock sentences voiced; on a first visit loaded once Engage is pressed, with the choice of
// conversation, the ship and crew set up beside them meanwhile, and on a later visit loaded at once, as chosen before

// a download: its row's name, loading it, its size in MB, shown until it reports its own, or null when unknown until then, and how
// its progress is shown
type Download = { name: string; load: (progress: Progress) => Promise<void>; size: number | null; shown: (arrived: number, total: number) => string };

const screen = element(".lcars__startup"),
		engage = element<HTMLButtonElement>(".lcars__startup-engage"),
		message = element(".lcars__startup-message"),
		place = element(".lcars__startup-setup"),
		choice = element<HTMLLabelElement>(".lcars__startup-choice"),
		conversation = choice.querySelector("input")!;

// speech recognition only where the browser can listen, and conversation only where chosen
const downloads: Download[] = [
	...(supported ? [{ name: "listening", load: loadListening, size: config.listen.size, shown: inMegabytes }] : []),
	{ name: "embedder", load: loadEmbedder, size: config.search.size, shown: inMegabytes },
	...Object.keys(voices).map(name => ({ name, load: (progress: Progress) => loadVoice(name, progress), size: null, shown: inMegabytes })),
	{ name: "language", load: loadLanguageModel, size: config.llm.size, shown: inMegabytes }
];

// the computer's stock sentences, voiced once its voice is loaded, so the voice isn't busy with them once the interface is up
const phrases: Download = { name: "phrases", load: voiceStock, size: null, shown: (done, total) => `${done} / ${total} phrases` };

// the startup screen: finding whether conversation can be offered, waiting for Engage, loading, loaded while the ship and crew are set
// up, failed with why, to try again, or done
type Startup =
	| { state: "checking" }
	| { state: "waiting"; offered: boolean }
	| { state: "loading"; offered: boolean }
	| { state: "loaded"; offered: boolean }
	| { state: "failed"; offered: boolean; error: string }
	| { state: "done" };

let startup: Startup = { state: "checking" };

// the downloads loaded already, so trying again after a failure loads only the rest
const loaded = new Set<string>();

function row(name: string): HTMLElement {
	return screen.querySelector<HTMLElement>(`[data-download=${name}]`)!;
}

// show each download's size where it is known, and hide speech recognition where the browser can't listen
function showSizes(): void {
	row("listening").hidden = !supported;
	downloads.filter(download => download.size).forEach(download => {
		row(download.name).querySelector(".lcars__download-size")!.textContent = `${download.size} MB`;
	});
}

// show how much of a download has arrived
function progress(download: Download): Progress {
	const item = row(download.name),
			bar = item.querySelector("progress")!,
			size = item.querySelector(".lcars__download-size")!;
	return (arrived, total) => {
		bar.value = total ? arrived / total : 0;
		size.textContent = download.shown(arrived, total);
	};
}

// mark a download as loaded
function finished(name: string): void {
	const item = row(name);
	loaded.add(name);
	item.dataset.state = "done";
	item.querySelector("progress")!.value = 1;
	item.querySelector(".lcars__download-size")!.textContent = "Online";
}

// load a download, failing with its name
function loadOne(download: Download): Promise<void> {
	return download.load(progress(download)).then(
		() => finished(download.name),
		(error: Error) => Promise.reject(new Error(`${row(download.name).querySelector(".lcars__download-name")!.textContent}: ${error.message}`))
	);
}

// load the chosen downloads not loaded yet, conversation only when wanted: the computer's voice first on its own, as it would otherwise
// share the bandwidth with the rest and arrive last, then its stock sentences voiced while the rest download together, failing with
// the first that can't be loaded
function loadAll(wanted: boolean): Promise<void> {
	const chosen = downloads.filter(download => (download.name !== "language" || wanted) && !loaded.has(download.name));
	return Promise.all(chosen.filter(download => download.name === "computer").map(loadOne)).then(() => Promise.all([
		...chosen.filter(download => download.name !== "computer").map(loadOne),
		loaded.has(phrases.name) ? Promise.resolve() : loadOne(phrases)
	])).then(() => undefined);
}

// the one place the startup screen changes: Engage and the choice of conversation only while waiting to start, what is happening
// said beneath them, and the screen gone once done
function go(next: Startup): void {
	const idle = next.state === "waiting" || next.state === "failed";
	startup = next;
	engage.disabled = !idle;
	conversation.disabled = !idle;
	choice.hidden = !("offered" in next && next.offered);
	message.textContent = next.state === "loading" ? "Loading…"
		: next.state === "loaded" ? "Loaded. Press Done once the ship and crew are ready."
		: next.state === "failed" ? `${next.error}. Press Engage to try again.`
		: "";
	screen.hidden = next.state === "done";
}

// show the startup screen until every chosen download is loaded and, on a first visit, the settings are saved, waiting for Engage
// first on a first visit, or after a failure, offering conversation where the graphics can run it
export function startUp(): Promise<void> {
	showSizes();
	conversation.checked = stored("conversation", false);
	go({ state: "checking" });
	return new Promise(resolve => {

		// load what is chosen, and on a first visit set up the settings meanwhile, the same wait when trying again after a failure
		const begin = (offered: boolean) => {
			const wanted = offered && conversation.checked;
			context.resume();
			navigator.storage?.persist();
			store("conversation", conversation.checked);
			row("language").hidden = !wanted;
			go({ state: "loading", offered });
			Promise.all([
				loadAll(wanted).then(() => {
					if (startup.state === "loading" && settingUp()) {
						go({ state: "loaded", offered });
					}
				}),
				settingsSaved() ? Promise.resolve() : setUpFirst(place)
			]).then(() => {
				go({ state: "done" });
				resolve();
			}, (error: Error) => go({ state: "failed", offered, error: error.message }));
		};
		engage.addEventListener("click", () => {
			if (startup.state === "waiting" || startup.state === "failed") {
				begin(startup.offered);
			}
		});
		languageModelSupported().then(offered => settingsSaved() ? begin(offered) : go({ state: "waiting", offered }));
	});
}

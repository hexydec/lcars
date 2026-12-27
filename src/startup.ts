import config, { applySettings } from "../core/config.ts";
import type { Progress } from "../core/downloads.ts";
import { loadLanguageModel } from "../core/llm.ts";
import { languageModelSupported, loadEmbedder } from "../core/models.ts";
import { settingsSaved } from "../core/settings.ts";
import { loadVoice, voiceStock, voices } from "../core/speech.ts";
import { store, stored } from "../core/store.ts";
import { context } from "./audio.ts";
import { element } from "./dom.ts";
import { loadListening, supported } from "./listener.ts";
import { setUpFirst } from "./setup.ts";

// the startup screen: what the computer downloads from Hugging Face, or reads from the browser's cache on a later visit, each shown as
// it arrives, then the computer's stock sentences voiced, loaded once Engage is pressed, as the page may only start sound after a press;
// on a first visit the ship and crew are set up beside them meanwhile

// a download: its row's name, loading it, its size in MB, shown until it reports its own, or null when unknown until then, and how
// its progress is shown
type Download = { name: string; load: (progress: Progress) => Promise<void>; size: number | null; shown: (arrived: number, total: number) => string };

function megabytes(bytes: number): string {
	return (bytes / 1e6).toFixed(0);
}

function inMegabytes(arrived: number, total: number): string {
	return total ? `${megabytes(arrived)} / ${megabytes(total)} MB` : `${megabytes(arrived)} MB`;
}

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

// whether conversation is offered and chosen
function wanted(): boolean {
	return !choice.hidden && conversation.checked;
}

// load a download, failing with its name
function loadOne(download: Download): Promise<void> {
	return download.load(progress(download)).then(
		() => finished(download.name),
		(error: Error) => Promise.reject(new Error(`${row(download.name).querySelector(".lcars__download-name")!.textContent}: ${error.message}`))
	);
}

// load the chosen downloads not loaded yet, all at once, voicing the stock sentences once the computer's voice is loaded, failing with
// the first that can't be loaded
function loadAll(): Promise<void> {
	const chosen = downloads.filter(download => (download.name !== "language" || wanted()) && !loaded.has(download.name)),
			loading = new Map(chosen.map(download => [download.name, loadOne(download)]));
	return Promise.all([
		...loading.values(),
		(loading.get("computer") ?? Promise.resolve()).then(() => loaded.has(phrases.name) ? undefined : loadOne(phrases))
	]).then(() => undefined);
}

// show the startup screen until Engage is pressed, every chosen download is loaded and, on a first visit, the settings are saved,
// offering conversation where the graphics can run it
export function startUp(): Promise<void> {
	let settled: Promise<void> | null = null;
	showSizes();
	conversation.checked = stored("conversation", false);
	languageModelSupported().then(able => {
		choice.hidden = !able;
	});
	return new Promise(resolve => {
		engage.addEventListener("click", () => {
			context.resume();
			navigator.storage?.persist();
			store("conversation", conversation.checked);
			row("language").hidden = !wanted();
			engage.disabled = true;
			conversation.disabled = true;
			message.textContent = "Loading…";

			// the settings set up once, while the downloads load, and those loaded again on trying again after a failure
			settled ??= settingsSaved() ? Promise.resolve() : setUpFirst(place).then(applySettings);
			Promise.all([
				loadAll().then(() => {
					if (!place.hidden) {
						message.textContent = "Loaded. Press Done once the ship and crew are ready.";
					}
				}),
				settled
			]).then(() => {
				screen.hidden = true;
				resolve();
			}, (error: Error) => {
				message.textContent = `${error.message}. Press Engage to try again.`;
				engage.disabled = false;
				conversation.disabled = false;
			});
		});
	});
}

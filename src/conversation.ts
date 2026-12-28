import { ask, asked, cancelRequest, type Confirm, type Mode, type Turn } from "./api.ts";
import { context, load, play, setMuted, silence } from "./audio.ts";
import { element } from "./dom.ts";
import { on, signal } from "./events.ts";
import { Listener, supported } from "./listener.ts";
import { addEntry, appendAction, appendText, clearLog, type Entry } from "./log.ts";
import { quieten } from "./engine.ts";

import { chirp, isSound, repeat } from "./sounds.ts";
import { decode, phrase, speak, transmit } from "./voice.ts";
import { hasCode, leadingWake, maskCode, wake } from "./wake.ts";

// what a listening window is open for: a command after the wake word alone or after a reply, the authorisation code, or a message
type Awaiting = "wake" | "follow-up" | "code" | "message";

// what the computer is doing:
// offline: the microphone is off, though typed commands are still taken
// idle: listening for the wake word
// awaiting: taking a command without the wake word, after the wake word alone, after a reply, for the authorisation code, or for a message being recorded
// thinking: carrying out a command, which can be cancelled
// speaking: saying a command's reply, which can be cancelled, or pushed speech
// recording: taking down a personal log, every phrase as said
export type State =
	| { state: "offline" }
	| { state: "idle" }
	| { state: "awaiting"; for: Awaiting }
	| { state: "thinking"; controller: AbortController }
	| { state: "speaking"; controller: AbortController | null }
	| { state: "recording" };

const labels: Record<State["state"], string> = {
	offline: "Offline",
	idle: "Listening",
	awaiting: "Awaiting command",
	thinking: "Processing",
	speaking: "Responding",
	recording: "Recording log"
};

// how long a listening window stays open and what its closing does; a message's stays open until it is sent or dropped
const windows: Record<Exclude<Awaiting, "message">, { milliseconds: number; close: () => void }> = {
	wake: { milliseconds: 8000, close: endTransmission },
	"follow-up": { milliseconds: 8000, close: endTransmission },
	code: { milliseconds: 20000, close: cancel }
};

// words that cancel whatever the computer is doing
const cancels = /^\W*(?:cancel(?: that| command| request)?|never ?mind|belay that(?: order)?|disregard(?: that)?|forget (?:it|that)|scratch that|abort)\W*$/i;

// the tones before a reply: an action carried out, the self-destruct klaxon, or a refusal
const confirmations: Record<Confirm, () => Promise<void>> = {
	executed: () => chirp("executed"),
	klaxon: () => repeat("redAlert", 3),
	denied: () => chirp("denied")
};

const dom = {
	status: element(".lcars__status"),
	meter: element(".lcars__meter-level"),
	form: element<HTMLFormElement>(".lcars__input"),
	input: element<HTMLInputElement>(".lcars__input .lcars__input-text"),
	execute: element<HTMLButtonElement>(".lcars__input [type=submit]"),
	listen: element<HTMLButtonElement>("[data-action=listen]"),
	mute: element<HTMLButtonElement>("[data-action=mute]"),
	cancel: element<HTMLButtonElement>("[data-action=cancel]"),
	clear: element<HTMLButtonElement>("[data-action=clear]")
};

const history: Turn[] = [];
let state: State = { state: "offline" },
		mode: Mode = "command",
		muted = false;

// the open listening window's closing, set only as the state changes
let timer = 0;

// how long a phrase not said to the computer stays shown in the command box, and its clearing
const overheardFor = 4000;
let overheard = 0;

// alerts being spoken, which play over whatever the computer is doing
let alerting = 0;

// speech pushed by the computer core, such as a mission's events, played in turn when the computer is free
let narration = Promise.resolve(),
		waiting: (() => void)[] = [];

const listener = supported ? new Listener(heard, hearing, listenerFailed, setLevel) : null;

// the one place the state changes: the window before it closes, and the input, engines, buttons and listening follow the next
function change(next: State): void {
	clearTimeout(timer);
	state = next;
	if (next.state === "awaiting" && next.for !== "message") {
		timer = window.setTimeout(windows[next.for].close, windows[next.for].milliseconds);
	}
	dom.status.dataset.state = next.state;
	dom.status.textContent = labels[next.state];
	dom.input.type = awaitingFor("code") ? "password" : "text";
	dom.execute.hidden = !isFree();
	dom.cancel.hidden = isFree();
	quieten(next.state === "awaiting" || !isFree());
	heed();
	if (isFree()) {
		waiting.forEach(resolve => resolve());
		waiting = [];
	}
}

function isFree(): boolean {
	return state.state === "offline" || state.state === "idle" || state.state === "awaiting" || state.state === "recording";
}

// whether a listening window is open for any of these
function awaitingFor(...kinds: Awaiting[]): boolean {
	return state.state === "awaiting" && kinds.includes(state.for);
}

// whether only the microphone can answer what the computer waits for, as a code or a message can still be typed
function hearingOnly(): boolean {
	return state.state === "idle" || state.state === "recording" || awaitingFor("wake", "follow-up");
}

// the one place listening pauses and resumes: paused while the computer is busy or an alert plays, so it doesn't hear itself
function heed(): void {
	if (isFree() && !alerting) {
		listener?.resume();
	} else {
		listener?.pause();
	}
}

// resolve once the computer is not busy with a command
function whenFree(): Promise<void> {
	return isFree() ? Promise.resolve() : new Promise(resolve => waiting.push(resolve));
}

// show the microphone level, scaled so quiet speech still moves the bar
function setLevel(level: number): void {
	dom.meter.style.width = `${Math.min(Math.sqrt(level) * 100, 100)}%`;
}

// return to listening, or recording a personal log, or offline when the microphone is off
function rest(): void {
	change(!listener?.active() ? { state: "offline" } : mode === "dictation" ? { state: "recording" } : { state: "idle" });
}

// a listening window closed with nothing said: sound the end of transmission, and go back to needing the wake word
function endTransmission(): void {
	chirp("transmissionEnd");
	rest();
}

// after a reply, wait for the code the core asked for, or for a message while it is recorded, or briefly for a follow-up
function awaitFollowUp(): void {
	const question = asked();
	if (question === "code") {
		change({ state: "awaiting", for: "code" });
	} else if (listener?.active() && mode === "command") {
		change({ state: "awaiting", for: question === "recording" ? "message" : "follow-up" });
	} else {
		rest();
	}
}

// whether a command cancels, rather than going to the computer core; an awaited code's cancel goes to the core, which says so
function cancelling(command: string): boolean {
	return !awaitingFor("code") && mode === "command" && cancels.test(command);
}

// what a phrase says to the computer: every phrase while recording a log or awaiting a command, less a wake word it starts with,
// otherwise only what follows the wake word, wherever it was said
function addressed(transcript: string): string | null {
	return state.state === "recording" || state.state === "awaiting" ? leadingWake(transcript) ?? transcript.trim() : state.state === "idle" ? wake(transcript) : null;
}

// handle a phrase from speech recognition: the wake word alone opens a window for the command, or keeps the code's or a message's open
function heard(transcript: string): void {
	const command = addressed(transcript);
	if (command && cancelling(command)) {
		cancel();
	} else if (command) {
		execute(command);
	} else if (command === "" && awaitingFor("code", "message")) {
		chirp("received");
	} else if (command === "" && state.state !== "recording") {
		change({ state: "awaiting", for: "wake" });
		chirp("received");
	} else if (command === null && state.state === "idle") {
		overhear(transcript);
	}
}

// show a phrase heard without the wake word dimmed in the command box for a moment, so it is clear what was heard
function overhear(transcript: string): void {
	dom.input.placeholder = `Heard: ${transcript}`;
	dom.input.classList.add("lcars__input-text--overheard");
	overheard = window.setTimeout(() => hearing(""), overheardFor);
}

// show in the command box that a phrase is being taken down, in place of any phrase overheard
function hearing(transcript: string): void {
	clearTimeout(overheard);
	dom.input.classList.remove("lcars__input-text--overheard");
	dom.input.placeholder = transcript || "Enter command";
}

// send a command to the computer: the processing sound plays once, then "processing" is said if the model is working on it,
// or the tone confirming or refusing it sounds, before the reply is spoken
async function execute(command: string): Promise<void> {
	const dictating = mode === "dictation",
			prompted = awaitingFor("code"),
			code = prompted || hasCode(command),
			said = addEntry(dictating && !code ? "log" : "user", prompted ? "Authorisation code: ••••••••" : maskCode(command)),
			controller = new AbortController(),
			reply = () => entry ??= addEntry("computer", "");
	change({ state: "thinking", controller });
	let entry: Entry | null = null,
			playing = dictating ? Promise.resolve() : chirp("processing"),
			confirmed = false,
			modelled = false,
			failure: Error | null = null;

	// play sounds and speech in turn, skipping the rest once the command is cancelled
	const then = (next: () => Promise<void>) => {
		playing = playing.then(async () => {
			if (!controller.signal.aborted) {
				await next();
			}
		});
	};
	try {
		for await (const event of ask(command, history, !muted, controller.signal)) {

			// show sentences and actions as they arrive
			if (event.type === "sentence") {
				appendText(reply(), event.text);
			} else if (event.type === "action") {
				appendAction(dictating ? said : reply(), event.text);
			} else if (event.type === "confirm") {
				confirmed = true;
				then(confirmations[event.sound]);
			} else if (event.type === "model") {
				modelled = true;
				then(async () => speak(await phrase("processing")));

			// play each sentence's audio in turn, signalling each as it starts, the model's answer after a positive beep unless a tone already sounded
			} else if (event.type === "audio") {
				then(async () => {
					const buffer = await decode(event.wav);
					if (state.state === "thinking") {
						if (modelled && !confirmed) {
							await chirp("answer");
						}
						change({ state: "speaking", controller });
					}
					signal({ type: "saying" });
					await speak(buffer);
				});
			} else if (event.type === "error") {
				throw new Error(event.text);

			// an authorisation code answers the request before it, so its reply replaces the one that asked for the code
			} else if (event.type === "done" && prompted && history.at(-1)?.role === "assistant") {
				history.at(-1)!.content = event.reply;
			} else if (event.type === "done" && !code && !dictating) {
				history.push({ role: "user", content: command }, { role: "assistant", content: event.reply });
			}
		}
		await playing;
	} catch (error) {
		failure = error as Error;
	}
	if (controller.signal.aborted) {
		addEntry("computer", "Command cancelled.");
		await chirp("transmissionEnd");
	} else if (failure) {
		addEntry("error", failure.message);
		await chirp("warning");
		await speak(await phrase("warning"));
	}
	signal({ type: "replied" });
	if (controller.signal.aborted) {
		rest();
	} else {
		awaitFollowUp();
	}
}

// stop the command and anything said, or close the window, before the core drops its request, so a dropped message finds it closed
function cancel(): void {
	if (state.state === "thinking" || state.state === "speaking") {
		state.controller?.abort();
	}
	silence();
	if (isFree()) {
		endTransmission();
	}
	cancelRequest();
}

// give a command from the interface, such as a button, while the computer is free
export function order(command: string): void {
	if (isFree()) {
		context.resume();
		execute(command);
	}
}

// play pushed speech: its sound, then its audio clip, or else the words when it has none or the clip can't be played
async function utter(wav: ArrayBuffer | null, sound: string | null, voice: string | null, clip: string | null): Promise<void> {
	if (sound && isSound(sound)) {
		await chirp(sound);
	}
	const played = clip ? await load(`missions/${encodeURIComponent(clip)}`).then(play).then(() => true, () => false) : false;
	if (wav && !played) {
		const buffer = await decode(wav);
		await (voice ? transmit(buffer) : speak(buffer));
	}
}

// run something once all pushed speech so far has played, such as showing the ship lost
export function afterNarration(action: () => void): void {
	narration = narration.then(action);
}

// a message being recorded holds its window open until it is sent or dropped, and its dropping closes the window
on("recording", ({ to }) => {
	if (to === null && awaitingFor("message")) {
		endTransmission();
	}
});

// pushed speech plays once the computer is free, then a reply is taken without the wake word; a transmission is logged with who sent
// it, shown on the main viewer while it plays, and sounds the end of transmission as it closes
on("speech", ({ text, wav, sound, voice, clip, from }) => {
	afterNarration(async () => {
		await whenFree();
		change({ state: "speaking", controller: null });
		if (from) {
			addEntry("comms", `${from}: ${text}`);
			signal({ type: "transmission", from });
		} else if (text) {
			addEntry("computer", text);
		}
		await utter(wav, sound, voice, clip).catch((error: Error) => addEntry("error", `Unable to play pushed speech: ${error.message}`));
		if (from) {
			signal({ type: "transmission", from: null });
			await chirp("transmissionEnd");
		}
		awaitFollowUp();
	});
});

// a timer or reminder going off is spoken at once, after the timer sound or the incoming message sound, with listening paused
on("alert", async ({ kind, text, wav }) => {
	addEntry("computer", text);
	alerting += 1;
	heed();
	await chirp(kind === "timer" ? "timer" : "incoming")
		.then(() => wav ? decode(wav).then(speak) : undefined)
		.catch((error: Error) => addEntry("error", `Unable to play the alert: ${error.message}`));
	alerting -= 1;
	heed();
});

// taking commands or recording a personal log
on("mode", event => {
	mode = event.mode;
	if (isFree()) {
		rest();
	}
});

function showListening(on: boolean): void {
	dom.listen.textContent = on ? "Voice on" : "Voice off";
	dom.listen.setAttribute("aria-pressed", String(on));
}

// speech recognition stopped with an error it cannot recover from
function listenerFailed(error: string): void {
	addEntry("error", `Speech recognition: ${error}`);
	showListening(false);
	if (hearingOnly()) {
		rest();
	}
}

// microphone on and off, listening paused at once if the computer is busy
dom.listen.addEventListener("click", async () => {
	await context.resume();
	if (!listener) {
		addEntry("error", "This browser can't listen to the microphone, so only typed commands are taken.");
	} else if (listener.active()) {
		listener.stop();
		showListening(false);
		if (hearingOnly()) {
			rest();
		}
	} else {
		await listener.start().catch((error: Error) => listenerFailed(error.message));
		showListening(listener.active());
		heed();
		if (state.state === "offline") {
			rest();
		}
	}
});

// typed commands, which need no wake word, though one typed is left out
dom.form.addEventListener("submit", async event => {
	event.preventDefault();
	const text = dom.input.value.trim(),
			command = awaitingFor("code") || mode === "dictation" ? text : leadingWake(text) || text;
	if (text && isFree()) {
		await context.resume();
		dom.input.value = "";
		if (cancelling(command)) {
			cancel();
		} else {
			execute(command);
		}
	}
});

// cancel with the button or Escape
dom.cancel.addEventListener("click", cancel);
document.addEventListener("keydown", event => {
	if (event.key === "Escape") {
		cancel();
	}
});

// sound on and off, shown in the top bar
dom.mute.addEventListener("click", () => {
	muted = !muted;
	setMuted(muted);
	dom.mute.textContent = muted ? "Muted" : "Sound on";
	dom.mute.setAttribute("aria-pressed", String(muted));
});

// clearing the log starts the conversation afresh
dom.clear.addEventListener("click", () => {
	clearLog();
	history.length = 0;
});

change(state);

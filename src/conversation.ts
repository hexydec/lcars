import { ask, cancelRequest, type Confirm, type Mode, type Turn } from "./api.ts";
import { context, load, play, setMuted, silence } from "./audio.ts";
import { element } from "./dom.ts";
import { on, signal } from "./events.ts";
import { Listener, prepare, supported } from "./listener.ts";
import { addEntry, appendAction, appendText, clearLog, type Entry } from "./log.ts";
import { quieten } from "./engine.ts";
import { duck } from "./player.ts";
import { chirp, isSound, repeat } from "./sounds.ts";
import { decode, phrase, speak, transmit } from "./voice.ts";
import { hasCode, maskCode, wake } from "./wake.ts";

// what the computer is doing:
// offline: the microphone is off, though typed commands are still taken
// idle: listening for the wake word
// awaiting: taking a command without the wake word, after the wake word alone, after a reply, or for the authorisation code
// thinking: carrying out a command
// speaking: saying a reply or pushed speech
// recording: taking down a personal log, every phrase as said
export type State = "offline" | "idle" | "awaiting" | "thinking" | "speaking" | "recording";

const labels: Record<State, string> = {
	offline: "Offline",
	idle: "Listening",
	awaiting: "Awaiting command",
	thinking: "Processing",
	speaking: "Responding",
	recording: "Recording log"
};

// how long a listening window stays open: after the wake word alone, after a reply, and for the authorisation code
const awaitTimeout = 8000;
const followUpTimeout = 8000;
const codeTimeout = 20000;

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
let state: State = "offline";
let mode: Mode = "command";
let muted = false;

// the command being carried out, so it can be cancelled, and the window open for a command without the wake word
let current: AbortController | null = null;
let awaitTimer = 0;

// whether the next command is an authorisation code, which is masked and kept out of the history
let secret = false;

// whether a message is being recorded, when what is said is taken without the wake word until it is sent or dropped
let transmitting = false;

// speech pushed by the computer core, such as a mission's events, played in turn when the computer is free
let narration = Promise.resolve();
let waiting: (() => void)[] = [];

const listener = supported ? new Listener(heard, hearing, listenerFailed, setLevel) : null;

// move to a state, turning music and the engines down whenever the computer is busy with a command, offering Cancel in place of
// Execute while it carries one out or speaks, and letting pushed speech play once it is free
function changeState(next: State): void {
	const busy = next === "awaiting" || next === "thinking" || next === "speaking";
	state = next;
	dom.status.dataset.state = next;
	dom.status.textContent = labels[next];
	dom.execute.hidden = !isFree();
	dom.cancel.hidden = isFree();
	duck(busy);
	quieten(busy);
	if (isFree()) {
		waiting.forEach(resolve => resolve());
		waiting = [];
	}
}

function isFree(): boolean {
	return state === "offline" || state === "idle" || state === "awaiting" || state === "recording";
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
	secret = false;
	dom.input.type = "text";
	changeState(!listener?.active ? "offline" : mode === "dictation" ? "recording" : "idle");
}

// a listening window closed with nothing said: sound the end of transmission, and go back to needing the wake word
function endTransmission(): void {
	chirp("transmissionEnd");
	rest();
}

// open a window for a command without the wake word, closing it after a time
function awaitFor(milliseconds: number, then: () => void): void {
	changeState("awaiting");
	clearTimeout(awaitTimer);
	awaitTimer = window.setTimeout(then, milliseconds);
}

// after a reply, take a follow-up without the wake word for a short time, or for as long as a message is being recorded, leaving any music
// at full volume
function awaitFollowUp(): void {
	if (listener?.active && mode === "command") {
		if (transmitting) {
			clearTimeout(awaitTimer);
			changeState("awaiting");
		} else {
			awaitFor(followUpTimeout, endTransmission);
		}
		duck(false);
	} else {
		rest();
	}
}

// wait for an authorisation code, spoken or typed
function awaitCode(): void {
	awaitFor(codeTimeout, cancel);
	secret = true;
	dom.input.type = "password";
}

// whether a command cancels, rather than going to the computer core; an awaited code's cancel goes to the core, which says so
function cancelling(command: string): boolean {
	return !secret && mode === "command" && cancels.test(command);
}

// what a phrase says to the computer: every phrase while recording a log or awaiting a command, otherwise only what follows the wake word
function addressed(transcript: string): string | null {
	return state === "recording" || state === "awaiting" ? wake(transcript) ?? transcript.trim() : state === "idle" ? wake(transcript) : null;
}

// handle a phrase from speech recognition: the wake word alone opens a window for the command, and nothing is taken while the computer is busy
function heard(transcript: string): void {
	const command = addressed(transcript);
	if (command && cancelling(command)) {
		cancel();
	} else if (command) {
		clearTimeout(awaitTimer);
		execute(command);
	} else if (command === "" && state !== "recording") {
		awaitFor(awaitTimeout, endTransmission);
		chirp("received");
	}
}

// show the words being recognised in the command box, once they are said to the computer, without the wake word
function hearing(transcript: string): void {
	dom.input.placeholder = (transcript && addressed(transcript)) || "Enter command";
}

// send a command to the computer: the processing sound plays once, then "processing" is said if the model is working on it,
// or the tone confirming or refusing it sounds, before the reply is spoken
async function execute(command: string): Promise<void> {
	const dictating = mode === "dictation";
	const prompted = secret;
	const code = prompted || hasCode(command);
	const said = addEntry(dictating && !code ? "log" : "user", prompted ? "Authorisation code: ••••••••" : maskCode(command));
	let entry: Entry | null = null;
	const reply = () => entry ??= addEntry("computer", "");
	const controller = new AbortController();
	current = controller;
	changeState("thinking");
	listener?.pause();
	let speaking = false;
	let playing = dictating ? Promise.resolve() : chirp("processing");
	let codeNext = false;
	let confirmed = false;
	let modelled = false;
	let failure: Error | null = null;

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
			} else if (event.type === "secret") {
				codeNext = true;
			} else if (event.type === "model") {
				modelled = true;
				then(async () => speak(await phrase("processing")));

			// play each sentence's audio in turn, signalling each as it starts, the model's answer after a positive beep unless a tone already sounded
			} else if (event.type === "audio") {
				then(async () => {
					const buffer = await decode(event.wav);
					if (!speaking) {
						speaking = true;
						if (modelled && !confirmed) {
							await chirp("answer");
						}
						changeState("speaking");
					}
					signal({ type: "saying" });
					await speak(buffer);
				});
			} else if (event.type === "error") {
				throw new Error(event.text);

			// an authorisation code answers the request before it, so its reply replaces the one that asked for the code
			} else if (prompted && history.at(-1)?.role === "assistant") {
				history.at(-1)!.content = event.reply;
			} else if (!code && !dictating) {
				history.push({ role: "user", content: command }, { role: "assistant", content: event.reply });
			}
		}
		await playing;
	} catch (error) {
		failure = error as Error;
	}
	current = null;
	if (controller.signal.aborted) {
		addEntry("computer", "Command cancelled.");
		await chirp("transmissionEnd");
	} else if (failure) {
		addEntry("error", failure.message);
		await chirp("warning");
		await speak(await phrase("warning"));
	}
	signal({ type: "replied" });
	listener?.resume();
	if (controller.signal.aborted) {
		rest();
	} else if (codeNext) {
		awaitCode();
	} else {
		awaitFollowUp();
	}
}

// stop the command being carried out and anything being said, or close a listening window, and drop any request waiting for authorisation
// or any message being recorded
function cancel(): void {
	current?.abort();
	silence();
	clearTimeout(awaitTimer);
	cancelRequest();
	if (transmitting) {
		signal({ type: "recording", to: null, sent: false });
	}
	if (isFree()) {
		endTransmission();
	}
}

// give a command from the interface, such as a button, while the computer is free
export function order(command: string): void {
	if (isFree()) {
		context.resume();
		clearTimeout(awaitTimer);
		execute(command);
	}
}

// play pushed speech: its sound, then its audio clip, or else the words when it has none or the clip can't be played
async function utter(wav: string, sound: string | null, voice: string | null, clip: string | null): Promise<void> {
	if (sound && isSound(sound)) {
		await chirp(sound);
	}
	const played = clip ? await load(`/api/mission/clip?name=${encodeURIComponent(clip)}`).then(play).then(() => true, () => false) : false;
	if (wav && !played) {
		const buffer = await decode(wav);
		await (voice ? transmit(buffer) : speak(buffer));
	}
}

// run something once all pushed speech so far has played, such as showing the ship lost
export function afterNarration(action: () => void): void {
	narration = narration.then(action);
}

// pushed speech plays once the computer is free, then a reply is taken without the wake word; a transmission is logged with who sent
// it, shown on the main viewer while it plays, and sounds the end of transmission as it closes
// a message being recorded keeps the window for a command open until it is sent or dropped, and its dropping closes the window
on("recording", ({ to }) => {
	transmitting = to !== null;
	if (!transmitting && state === "awaiting") {
		clearTimeout(awaitTimer);
		endTransmission();
	}
});

on("speech", ({ text, wav, sound, voice, clip, from }) => {
	afterNarration(async () => {
		await whenFree();
		changeState("speaking");
		listener?.pause();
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
		listener?.resume();
		awaitFollowUp();
	});
});

// a timer or reminder going off is spoken at once, after the timer sound or the incoming message sound
on("alert", async ({ kind, text, wav }) => {
	const free = isFree();
	addEntry("computer", text);
	if (free) {
		listener?.pause();
	}
	await chirp(kind === "timer" ? "timer" : "incoming");
	if (wav) {
		await speak(await decode(wav));
	}
	if (free) {
		listener?.resume();
	}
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
	if (isFree()) {
		changeState("offline");
	}
}

// microphone on and off, checking the on-device speech model is installed before the first start
dom.listen.addEventListener("click", async () => {
	const lang = listener && !listener.active ? await prepare(message => addEntry("computer", message)) : null;
	await context.resume();
	if (!listener) {
		addEntry("error", "Speech recognition is not available in this browser. Use Firefox 160 or later.");
	} else if (listener.active) {
		listener.stop();
		showListening(false);
		if (isFree()) {
			changeState("offline");
		}
	} else if (lang) {
		await listener.start(lang);
		showListening(true);
		if (state === "offline") {
			changeState("idle");
		}
	}
});

// typed commands, which need no wake word, though one typed is left out
dom.form.addEventListener("submit", async event => {
	event.preventDefault();
	const text = dom.input.value.trim();
	const command = secret || mode === "dictation" ? text : wake(text) || text;
	if (text && isFree()) {
		await context.resume();
		clearTimeout(awaitTimer);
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

phrase("processing");
phrase("warning");
changeState(state);

import { ask, cancelRequest, listen, memoryFile, memoryTree, type Mode, type PushEvent, type Turn } from "./api.ts";
import { context, load, play, setMuted, silence } from "./audio.ts";
import { hasCode, Listener, maskCode, prepare, supported, wake } from "./listener.ts";
import { duck, setErrorHandler, update as updatePlayer } from "./player.ts";
import { chirp, isSound, loop, preload, repeat } from "./sounds.ts";
import { addEntry, appendAction, appendText, clearLog, dom, renderTree, setCondition, setCountdown, setLevel, setShields, setSimulation, setState, showDestruct, showDetonation, showDoc, showPanel, type Entry, type State } from "./ui.ts";
import { hit, showScreen } from "./viewscreen.ts";
import { decode, phrase, speak, transmit } from "./voice.ts";

const history: Turn[] = [];
const awaitTimeout = 8000;
const codeTimeout = 20000;

// how long after a reply a follow-up is taken without the wake word
const followUpTimeout = 8000;

// replies that refuse or reject an entry, which sound the entry error beep first
const refusal = /^(?:Unable to comply|Authorisation (?:code rejected|failed)|No music matches|No music is queued|Unable to locate|No place called|There is no)/;

// words that cancel whatever the computer is doing
const cancels = /^\W*(?:cancel(?: that| command| request)?|never ?mind|belay that(?: order)?|disregard(?: that)?|forget (?:it|that)|scratch that|abort)\W*$/i;
let state: State = "offline";
let mode: Mode = "command";

// the command being carried out, so it can be cancelled
let current: AbortController | null = null;
let awaitTimer = 0;
let muted = false;

// whether the next command is an authorisation code, which is masked and kept out of the history
let secret = false;

// the red alert klaxon while it sounds
let stopKlaxon = () => {};
let connectedOnce = false;

// the self-destruct countdown while it runs
let countdown = 0;

// the ship's shields, and a running simulation's, which are shown in their place while it runs
let shieldsRaised = false;
let simulationShields: boolean | null = null;

// a running simulation's hull integrity, to show a hit on the viewer when it falls
let hull: number | null = null;

// speech pushed by the computer core, such as a simulation's events, played in turn when the computer is free
let narration = Promise.resolve();
let waiting: (() => void)[] = [];

const listener = supported ? new Listener(heard, hearing, listenerFailed, setLevel) : null;

// music is turned down whenever the computer is busy with a command
function changeState(next: State): void {
	state = next;
	setState(next);
	duck(next === "awaiting" || next === "thinking" || next === "speaking");
	if (isFree()) {
		waiting.forEach(resolve => resolve());
		waiting = [];
	}
}

// resolve once the computer is not busy with a command
function whenFree(): Promise<void> {
	return isFree() ? Promise.resolve() : new Promise(resolve => waiting.push(resolve));
}

// play pushed speech once the computer is free, after its sound, then take a reply without the wake word
function narrate(text: string, wav: string, sound: string | null, voice: string | null, clip: string | null): void {
	narration = narration.then(async () => {
		await whenFree();
		changeState("speaking");
		listener?.pause();
		if (text) {
			addEntry("computer", text);
		}
		if (sound && isSound(sound)) {
			await chirp(sound);
		}
		if (clip) {
			await play(await load(`/api/simulation/clip?name=${encodeURIComponent(clip)}`));
		}
		if (wav) {
			const buffer = await decode(wav);
			await (voice ? transmit(buffer) : speak(buffer));
		}
		listener?.resume();
		awaitFollowUp();
	});
}

function isFree(): boolean {
	return state === "offline" || state === "idle" || state === "awaiting" || state === "recording";
}

// return to listening, or recording a personal log, or offline when the microphone is off
function rest(): void {
	secret = false;
	dom.input.type = "text";
	changeState(!listener?.active ? "offline" : mode === "dictation" ? "recording" : "idle");
}

// memory browser
function openFile(path: string): void {
	memoryFile(path).then(markdown => showDoc(path, markdown));
}

function refreshMemory(): void {
	memoryTree().then(nodes => renderTree(nodes, openFile));
}

// a listening window closed with nothing said: sound the end of transmission, and go back to needing the wake word
function endTransmission(): void {
	chirp("transmissionEnd");
	rest();
}

// wake word heard alone: chirp and wait for the command
function awaitCommand(): void {
	changeState("awaiting");
	chirp("received");
	clearTimeout(awaitTimer);
	awaitTimer = window.setTimeout(endTransmission, awaitTimeout);
}

// after a reply, take a follow-up without the wake word for a short time, leaving any music at full volume
function awaitFollowUp(): void {
	if (listener?.active && mode === "command") {
		changeState("awaiting");
		duck(false);
		clearTimeout(awaitTimer);
		awaitTimer = window.setTimeout(endTransmission, followUpTimeout);
	} else {
		rest();
	}
}

// wait for an authorisation code, spoken or typed
function awaitCode(): void {
	changeState("awaiting");
	secret = true;
	dom.input.type = "password";
	clearTimeout(awaitTimer);
	awaitTimer = window.setTimeout(cancel, codeTimeout);
}

// whether a command cancels, rather than going to the computer core; an awaited code's cancel goes to the core, which says so
function cancelling(command: string): boolean {
	return !secret && mode === "command" && cancels.test(command);
}

// handle a phrase from speech recognition: while recording a log every phrase is taken down, otherwise only those after the wake word,
// and nothing while the computer is busy
function heard(transcript: string): void {
	const listening = state === "idle" || state === "awaiting";
	const command = state === "awaiting" ? wake(transcript) ?? transcript.trim() : wake(transcript);
	if (state === "recording") {
		execute(transcript.trim());
	} else if (listening && command && cancelling(command)) {
		cancel();
	} else if (listening && command) {
		clearTimeout(awaitTimer);
		execute(command);
	} else if (listening && command === "") {
		awaitCommand();
	}
}

// send a command to the computer: the processing sound plays once, then "processing" is said if the model is working on it,
// or a beep sounds if a command was carried out, before the reply is spoken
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
	let changedMemory = false;
	let codeNext = false;
	let executed = false;
	let denied = false;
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

			// show sentences and memory actions as they arrive
			if (event.type === "sentence") {
				appendText(reply(), event.text);
				if (!denied && !dictating && refusal.test(event.text)) {
					denied = true;
					then(() => chirp("denied"));
				}
			} else if (event.type === "action") {
				appendAction(dictating ? said : reply(), event.text);
				changedMemory ||= /^(write|append|edit)_/.test(event.text);

				// the self-destruct klaxon sounds in place of the beep, before the warning
				if (event.text === "self_destruct") {
					executed = true;
					then(() => repeat("redAlert", 3));
				}

				// a command that changed something: beep once before the confirmation is spoken
				if (!executed && !dictating && (event.direct || /^(write|append|edit)_memory/.test(event.text))) {
					executed = true;
					then(() => chirp("executed"));
				}
			} else if (event.type === "secret") {
				codeNext = true;
			} else if (event.type === "model") {
				modelled = true;
				then(async () => speak(await phrase("processing")));

			// play each sentence's audio in turn
			} else if (event.type === "audio") {
				then(async () => {
					const buffer = await decode(event.wav);
					if (!speaking) {
						speaking = true;

						// the model's answer is ready: a positive beep before it is spoken, unless a command or refusal beep already played
						if (modelled && !executed && !denied) {
							await chirp("answer");
						}
						changeState("speaking");
					}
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
	if (changedMemory) {
		refreshMemory();
	}
	listener?.resume();
	if (controller.signal.aborted) {
		rest();
	} else if (codeNext) {
		awaitCode();
	} else {
		awaitFollowUp();
	}
}

// stop the command being carried out and anything being said, or close a listening window,
// and drop any request waiting for authorisation
function cancel(): void {
	current?.abort();
	silence();
	clearTimeout(awaitTimer);
	cancelRequest();
	if (isFree()) {
		endTransmission();
	}
}

// speak a timer or reminder as it goes off, after the timer sound or the incoming message sound
async function announce(kind: "timer" | "reminder", text: string, wav: string | null): Promise<void> {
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
}

// events pushed by the computer core, the first condition being the state on connecting, set without sound
function pushed(event: PushEvent): void {
	if (event.type === "alert") {
		announce(event.kind, event.text, event.wav);
	} else if (event.type === "music") {
		updatePlayer(event.player);
	} else if (event.type === "destruct") {
		destruct(event.remaining, event.detonated);
	} else if (event.type === "shields") {
		shieldsRaised = event.raised;
		setShields(simulationShields ?? shieldsRaised);
	} else if (event.type === "simulation") {
		simulationShields = event.title === null ? null : event.values.shields === true;
		const integrity = event.title !== null && typeof event.values.hull === "number" ? event.values.hull : null;
		if (integrity !== null && hull !== null && integrity < hull) {
			hit(simulationShields === true);
		}
		hull = integrity;
		setSimulation(event.title, integrity);
		setShields(simulationShields ?? shieldsRaised);
		showScreen(event.screen);
	} else if (event.type === "speech") {
		narrate(event.text, event.wav, event.sound, event.voice, event.clip);
	} else if (event.type === "mode") {
		mode = event.mode;
		if (isFree()) {
			rest();
		}
	} else {
		setCondition(event.condition);
		stopKlaxon();
		if (connectedOnce && event.condition === "red") {
			stopKlaxon = loop("redAlert", 4);
		} else if (connectedOnce && event.condition === "yellow") {
			chirp("yellowAlert");
		} else if (connectedOnce && event.condition === "blue") {
			chirp("blueAlert");
		}
		connectedOnce = true;
	}
}

// start or end the self-destruct countdown, which locks the interface while it runs
function destruct(remaining: number | null, detonated: boolean): void {
	clearInterval(countdown);
	if (remaining !== null) {
		const ends = Date.now() + remaining;
		setCountdown(remaining);
		countdown = window.setInterval(() => setCountdown(ends - Date.now()), 250);
	}
	showDestruct(remaining !== null);
	if (detonated) {
		narration = narration.then(() => showDetonation());
	}
}

// show words in the command box as they are recognised
function hearing(transcript: string): void {
	dom.input.placeholder = transcript || "Enter command";
}

function showListening(on: boolean): void {
	dom.buttons.listen.textContent = on ? "Stop" : "Start";
	dom.buttons.listen.setAttribute("aria-pressed", String(on));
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
dom.buttons.listen.addEventListener("click", async () => {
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

// typed commands
dom.form.addEventListener("submit", async event => {
	event.preventDefault();
	const text = dom.input.value.trim();
	if (text && isFree()) {
		await context.resume();
		clearTimeout(awaitTimer);
		dom.input.value = "";
		const command = secret || mode === "dictation" ? text : wake(text) || text;
		if (cancelling(command)) {
			cancel();
		} else {
			execute(command);
		}
	}
});

// sidebar controls, with Escape to cancel too
dom.buttons.cancel.addEventListener("click", cancel);

document.addEventListener("keydown", event => {
	if (event.key === "Escape") {
		cancel();
	}
});

dom.buttons.mute.addEventListener("click", () => {
	muted = !muted;
	setMuted(muted);
	dom.buttons.mute.setAttribute("aria-pressed", String(muted));
});

// every sidebar button sounds as it is pressed
document.querySelectorAll(".lcars__sidebar .lcars__button").forEach(button => button.addEventListener("click", () => chirp("screen")));

dom.buttons.log.addEventListener("click", () => showPanel("log"));

dom.buttons.memory.addEventListener("click", () => {
	showPanel("memory");
	refreshMemory();
});

dom.buttons.music.addEventListener("click", () => showPanel("music"));

dom.buttons.clear.addEventListener("click", () => {
	clearLog();
	history.length = 0;
});

preload();
phrase("processing");
phrase("warning");
setState(state);
setErrorHandler(message => addEntry("error", message));
listen(pushed);

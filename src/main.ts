import { ask, listen, memoryFile, memoryTree, type Mode, type PushEvent, type Turn } from "./api.ts";
import { context, setMuted } from "./audio.ts";
import { hasCode, Listener, maskCode, prepare, supported, wake } from "./listener.ts";
import { duck, setErrorHandler, update as updatePlayer } from "./player.ts";
import { chirp, loop, preload, repeat } from "./sounds.ts";
import { addEntry, appendAction, appendText, clearLog, dom, renderTree, setCondition, setCountdown, setLevel, setState, showDestruct, showDetonation, showDoc, showPanel, type Entry, type State } from "./ui.ts";
import { decode, phrase, speak } from "./voice.ts";

const history: Turn[] = [];
const awaitTimeout = 8000;
const codeTimeout = 20000;

// how long after a reply a follow-up is taken without the wake word
const followUpTimeout = 8000;

// replies that refuse or reject an entry, which sound the entry error beep first
const refusal = /^(?:Unable to comply|Authorisation (?:code rejected|failed)|No music matches|No music is queued|Unable to locate|No place called|There is no)/;
let state: State = "offline";
let mode: Mode = "command";
let awaitTimer = 0;
let muted = false;

// whether the next command is an authorisation code, which is masked and kept out of the history
let secret = false;

// the red alert klaxon while it sounds
let stopKlaxon = () => {};
let connectedOnce = false;

// the self-destruct countdown while it runs
let countdown = 0;

const listener = supported ? new Listener(heard, hearing, listenerFailed, setLevel) : null;

// music is turned down whenever the computer is busy with a command
function changeState(next: State): void {
	state = next;
	setState(next);
	duck(next === "awaiting" || next === "thinking" || next === "speaking");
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
	awaitTimer = window.setTimeout(endTransmission, codeTimeout);
}

// handle a phrase from speech recognition: while recording a log every phrase is taken down, otherwise only those after the wake word,
// and nothing while the computer is busy
function heard(transcript: string): void {
	const listening = state === "idle" || state === "awaiting";
	const command = state === "awaiting" ? wake(transcript) ?? transcript.trim() : wake(transcript);
	if (state === "recording") {
		execute(transcript.trim());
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
	changeState("thinking");
	listener?.pause();
	let speaking = false;
	let playing = dictating ? Promise.resolve() : chirp("processing");
	let changedMemory = false;
	let codeNext = false;
	let executed = false;
	let denied = false;
	let modelled = false;
	try {
		for await (const event of ask(command, history, !muted)) {

			// show sentences and memory actions as they arrive
			if (event.type === "sentence") {
				appendText(reply(), event.text);
				if (!denied && !dictating && refusal.test(event.text)) {
					denied = true;
					playing = playing.then(() => chirp("denied"));
				}
			} else if (event.type === "action") {
				appendAction(dictating ? said : reply(), event.text);
				changedMemory ||= /^(write|append|edit)_/.test(event.text);

				// the self-destruct klaxon sounds in place of the beep, before the warning
				if (event.text === "self_destruct") {
					executed = true;
					playing = playing.then(() => repeat("redAlert", 3));
				}

				// a command that changed something: beep once before the confirmation is spoken
				if (!executed && !dictating && (event.direct || /^(write|append|edit)_memory/.test(event.text))) {
					executed = true;
					playing = playing.then(() => chirp("executed"));
				}
			} else if (event.type === "secret") {
				codeNext = true;
			} else if (event.type === "model") {
				modelled = true;
				playing = playing.then(async () => speak(await phrase("processing")));

			// play each sentence's audio in turn
			} else if (event.type === "audio") {
				playing = playing.then(async () => {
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
		addEntry("error", (error as Error).message);
		await chirp("warning");
		await speak(await phrase("warning"));
	}
	if (changedMemory) {
		refreshMemory();
	}
	listener?.resume();
	if (codeNext) {
		awaitCode();
	} else {
		awaitFollowUp();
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
		showDetonation();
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
		execute(secret || mode === "dictation" ? text : wake(text) || text);
	}
});

// sidebar controls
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

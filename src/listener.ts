import config from "../core/config.ts";
import { download, type Progress } from "../core/downloads.ts";
import { library, together } from "../core/models.ts";
import { escape } from "../core/spoken.ts";
import { context } from "./audio.ts";
import captureUrl from "./capture.ts?worker&url";
import type { FromVad, ToVad } from "./vad.ts";

// listening without the browser's own speech recognition: the microphone taken down to 16 kHz by an audio worklet, cut into phrases
// by the Silero voice activity model in its own worker, each phrase then written down by Moonshine, both running in the browser

export const supported = "mediaDevices" in navigator && "AudioWorkletNode" in window;

// the voice activity model's file, and how sure it must be that a frame is speech to start a phrase, and how unsure to end one
const vadFile = `https://huggingface.co/${config.listen.vad}/resolve/main/onnx/model.onnx`,
		speaking = 0.5,
		silent = 0.35;

// the frames of silence that end a phrase, the frames kept from before it starts so its first word isn't cut, and the most frames a
// phrase can run to, each frame 32 ms
const endAfter = 20,
		before = 10,
		longest = 600;

// words speech recognition writes for others often said, such as "whereas" for "where is", each matched whole whatever its case
const corrections = Object.entries(config.listen.corrections).map(([written, said]) => [new RegExp(`(?<![\\p{L}\\p{N}'’-])${escape(written)}(?![\\p{L}\\p{N}'’-])`, "giu"), said] as const);

// a phrase as written down, with the words speech recognition writes wrongly put right
function corrected(text: string): string {
	return corrections.reduce((so, [written, said]) => so.replace(written, said), text);
}

// the voice activity model's worker, and writing a phrase down, once loaded
let vad: Worker | null = null,
		transcribe: ((audio: Float32Array) => Promise<string>) | null = null;

// start the voice activity model's worker with the model, resolving once it has loaded it
function startVad(model: ArrayBuffer): Promise<Worker> {
	const worker = new Worker(new URL("./vad.ts", import.meta.url), { type: "module" });
	return new Promise((resolve, reject) => {
		worker.addEventListener("message", (event: MessageEvent<FromVad>) => {
			if ("ready" in event.data) {
				resolve(worker);
			} else if ("failed" in event.data) {
				reject(new Error(event.data.failed));
			}
		}, { once: true });
		worker.addEventListener("error", (event: ErrorEvent) => reject(new Error(event.message)), { once: true });
		worker.postMessage({ model } satisfies ToVad, [model]);
	});
}

// download the voice activity model and Moonshine, or read them from the cache, and load them, reporting their downloads together
export function loadListening(progress: Progress = () => {}): Promise<void> {
	const parts = { vad: { loaded: 0, total: 0 }, moonshine: { loaded: 0, total: 0 } },
			report = (part: keyof typeof parts) => (loaded: number, total: number) => {
				parts[part] = { loaded, total };
				progress(parts.vad.loaded + parts.moonshine.loaded, parts.vad.total + parts.moonshine.total);
			};
	return Promise.all([
		download(vadFile, report("vad")).then(startVad).then(worker => {
			vad = worker;
		}),
		library().then(({ pipeline }) => pipeline("automatic-speech-recognition", config.listen.model, { dtype: config.listen.dtype as "q8", progress_callback: together(report("moonshine")) })).then(recognise => {
			transcribe = audio => recognise(audio).then(result => corrected((Array.isArray(result) ? result[0] : result).text.trim()));
		})
	]).then(() => undefined);
}

// how often the microphone level is shown, in milliseconds
const frame = 100;

// what the listener is doing: stopped, opening the microphone, paused, or in a session waiting for speech or taking down a phrase
type Hearing =
	| { state: "stopped" }
	| { state: "opening" }
	| { state: "paused" }
	| { state: "waiting"; session: number; recent: Float32Array[] }
	| { state: "phrase"; session: number; frames: Float32Array[]; quiet: number };

// continuous listening that can be paused while the computer is busy, giving each phrase as it is written down
export class Listener {
	hearing: Hearing = { state: "stopped" };
	samples = new Float32Array(1024);
	onHeard: (transcript: string) => void;
	onHearing: (transcript: string) => void;
	onFailed: (error: string) => void;
	onLevel: (level: number) => void;

	// the sessions so far, the microphone once it is opening, and the phrases being written down, each taken in turn
	sessions = 0;
	opened: Promise<void> | null = null;
	writing = Promise.resolve();

	constructor(onHeard: (transcript: string) => void, onHearing: (transcript: string) => void, onFailed: (error: string) => void, onLevel: (level: number) => void) {
		this.onHeard = onHeard;
		this.onHearing = onHearing;
		this.onFailed = onFailed;
		this.onLevel = onLevel;
	}

	// the one place listening changes: a phrase begun shows that something is being said, and leaving the session forgets it
	change(next: Hearing): void {
		const was = this.hearing;
		this.hearing = next;
		if (next.state === "phrase" && was.state !== "phrase") {
			this.onHearing("…");
		} else if (!this.listening()) {
			this.onHearing("");
		}
	}

	// whether frames are being taken, and whether the microphone is on, though perhaps paused
	listening(): boolean {
		return this.hearing.state === "waiting" || this.hearing.state === "phrase";
	}

	active(): boolean {
		return this.hearing.state === "paused" || this.listening();
	}

	// whether a session is still the one being listened in, so work begun in one that has ended is dropped
	during(session: number): boolean {
		const now = this.hearing;
		return (now.state === "waiting" || now.state === "phrase") && now.session === session;
	}

	// begin a new session, waiting for speech
	listen(): void {
		this.sessions += 1;
		this.change({ state: "waiting", session: this.sessions, recent: [] });
	}

	// open the microphone, measuring its level and passing its frames through the worklet to the voice activity model
	async open(): Promise<void> {
		vad!.addEventListener("message", (event: MessageEvent<FromVad>) => this.judged(event.data));
		const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }),
				source = context.createMediaStreamSource(stream);
		await context.audioWorklet.addModule(captureUrl);
		const capture = new AudioWorkletNode(context, "capture"),
				meter = context.createAnalyser();
		capture.port.addEventListener("message", (event: MessageEvent<Float32Array>) => this.heard(event.data));
		capture.port.start();
		source.connect(capture);
		meter.fftSize = this.samples.length;
		source.connect(meter);
		setInterval(() => this.measure(meter), frame);
	}

	measure(meter: AnalyserNode): void {
		meter.getFloatTimeDomainData(this.samples);
		const peak = this.samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);
		this.onLevel(this.listening() ? peak : 0);
	}

	// a frame from the microphone, sent to be judged while listening
	heard(samples: Float32Array): void {
		const now = this.hearing;
		if (now.state === "waiting" || now.state === "phrase") {
			vad!.postMessage({ session: now.session, samples } satisfies ToVad, [samples.buffer]);
		}
	}

	// a frame judged, followed unless its session has ended by then, or the model failed
	judged(message: FromVad): void {
		if ("failed" in message) {
			this.fail(message.failed);
		} else if ("chance" in message) {
			this.follow(message.session, message.samples, message.chance);
		}
	}

	// start a phrase when speech is heard, keeping the frames before it, and end it after enough silence or once it runs too long
	follow(session: number, samples: Float32Array, chance: number): void {
		const now = this.hearing;
		if (now.state === "phrase" && now.session === session) {
			const frames = [...now.frames, samples],
					quiet = chance < silent ? now.quiet + 1 : 0;
			if (quiet >= endAfter || frames.length >= longest) {
				this.finish(session, frames.slice(0, frames.length - quiet + 2));
			} else {
				this.change({ ...now, frames, quiet });
			}
		} else if (now.state === "waiting" && now.session === session && chance >= speaking) {
			this.change({ state: "phrase", session, frames: [...now.recent, samples], quiet: 0 });
		} else if (now.state === "waiting" && now.session === session) {
			this.change({ ...now, recent: [...now.recent.slice(1 - before), samples] });
		}
	}

	// write a phrase down after any before it, giving it once written unless its session has ended since, as when listening paused
	finish(session: number, frames: Float32Array[]): void {
		const audio = new Float32Array(frames.length * frames[0].length);
		frames.forEach((part, i) => audio.set(part, i * part.length));
		this.change({ state: "waiting", session, recent: [] });
		this.writing = this.writing.then(() => this.during(session) ? transcribe!(audio) : "").then(text => {
			if (this.during(session) && text) {
				this.onHearing("");
				this.onHeard(text);
			} else if (this.during(session)) {
				this.onHearing("");
			}
		}, (error: Error) => this.fail(error.message));
	}

	// a model failed: stop listening, forgetting the phrase being said
	fail(error: string): void {
		if (this.hearing.state !== "stopped") {
			this.change({ state: "stopped" });
			this.onFailed(error);
		}
	}

	// start listening, opening the microphone if need be; a start overtaken while it opens leaves the listener as it is
	start(): Promise<void> {
		const opening: Hearing = { state: "opening" };
		this.opened ??= this.open().catch((error: Error) => {
			this.opened = null;
			throw error;
		});
		this.change(opening);
		return this.opened.then(() => {
			if (this.hearing === opening) {
				this.listen();
			}
		}, (error: Error) => {
			if (this.hearing === opening) {
				this.change({ state: "stopped" });
			}
			throw error;
		});
	}

	stop(): void {
		this.change({ state: "stopped" });
	}

	pause(): void {
		if (this.listening()) {
			this.change({ state: "paused" });
		}
	}

	resume(): void {
		if (this.hearing.state === "paused") {
			this.listen();
		}
	}
}

import config from "../core/config.ts";
import { download, type Progress } from "../core/downloads.ts";
import { library, runtime, together } from "../core/models.ts";
import { context } from "./audio.ts";
import captureUrl from "./capture.ts?worker&url";

// listening without the browser's own speech recognition: the microphone taken down to 16 kHz by an audio worklet, cut into phrases
// by the Silero voice activity model, each phrase then written down by Moonshine, both running in the browser

export const supported = "mediaDevices" in navigator && "AudioWorkletNode" in window;

// the voice activity model's file, and how sure it must be that a frame is speech to start a phrase, and how unsure to end one
const vadFile = `https://huggingface.co/${config.listen.vad}/resolve/main/onnx/model.onnx`,
		speaking = 0.5,
		silent = 0.35;

// the rate the models read, the frames of silence that end a phrase, the frames kept from before it starts so its first word isn't cut,
// and the most frames a phrase can run to, each frame 32 ms
const rate = 16000,
		endAfter = 20,
		before = 10,
		longest = 600;

// the voice activity model, and writing a phrase down, once loaded
let detect: ((frame: Float32Array) => Promise<number>) | null = null,
		transcribe: ((audio: Float32Array) => Promise<string>) | null = null;

// download the voice activity model and Moonshine, or read them from the cache, and load them, reporting their downloads together
export function loadListening(progress: Progress = () => {}): Promise<void> {
	const parts = { vad: { loaded: 0, total: 0 }, moonshine: { loaded: 0, total: 0 } },
			report = (part: keyof typeof parts) => (loaded: number, total: number) => {
				parts[part] = { loaded, total };
				progress(parts.vad.loaded + parts.moonshine.loaded, parts.vad.total + parts.moonshine.total);
			};
	return Promise.all([
		Promise.all([runtime(), download(vadFile, report("vad"))]).then(([{ ort }, model]) => ort.InferenceSession.create(new Uint8Array(model)).then(session => {
			let state = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);

			// each run given copies, as the runtime hands its inputs' memory to its worker, and the frame is kept for the phrase
			detect = frame => session.run({
				input: new ort.Tensor("float32", frame.slice(), [1, frame.length]),
				state,
				sr: new ort.Tensor("int64", BigInt64Array.from([BigInt(rate)]), [])
			}).then(output => {
				state = output.stateN as typeof state;
				return (output.output.data as Float32Array)[0];
			});
		})),
		library().then(({ pipeline }) => pipeline("automatic-speech-recognition", config.listen.model, { dtype: config.listen.dtype as "q8", progress_callback: together(report("moonshine")) })).then(recognise => {
			transcribe = audio => recognise(audio).then(result => (Array.isArray(result) ? result[0] : result).text.trim());
		})
	]).then(() => undefined);
}

// how often the microphone level is shown, in milliseconds
const frame = 100;

// continuous listening that can be paused while the computer is busy, giving each phrase as it is written down
export class Listener {
	active = false;
	paused = false;
	meter: AnalyserNode | null = null;
	samples = new Float32Array(1024);
	onHeard: (transcript: string) => void;
	onHearing: (transcript: string) => void;
	onFailed: (error: string) => void;
	onLevel: (level: number) => void;

	// the frames of the phrase being said, those kept from before it, the frames of silence since speech was last heard, and the phrases
	// being written down, so each is given in turn
	phrase: Float32Array[] | null = null;
	recent: Float32Array[] = [];
	quiet = 0;
	writing = Promise.resolve();
	judging = Promise.resolve();

	constructor(onHeard: (transcript: string) => void, onHearing: (transcript: string) => void, onFailed: (error: string) => void, onLevel: (level: number) => void) {
		this.onHeard = onHeard;
		this.onHearing = onHearing;
		this.onFailed = onFailed;
		this.onLevel = onLevel;
	}

	// open the microphone once, measuring its level and passing its frames through the worklet
	async open(): Promise<void> {
		if (!this.meter) {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }),
					source = context.createMediaStreamSource(stream);
			await context.audioWorklet.addModule(captureUrl);
			const capture = new AudioWorkletNode(context, "capture");
			capture.port.addEventListener("message", (event: MessageEvent<Float32Array>) => this.heard(event.data));
			capture.port.start();
			source.connect(capture);
			this.meter = context.createAnalyser();
			this.meter.fftSize = this.samples.length;
			source.connect(this.meter);
			setInterval(() => this.measure(), frame);
		}
	}

	measure(): void {
		this.meter!.getFloatTimeDomainData(this.samples);
		const peak = this.samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);
		this.onLevel(this.active && !this.paused ? peak : 0);
	}

	// a frame from the microphone, judged in turn while listening, as the voice activity model reads one frame after another
	heard(samples: Float32Array): void {
		if (this.active && !this.paused) {
			this.judging = this.judging.then(() => detect!(samples)).then(chance => this.follow(samples, chance), (error: Error) => this.fail(error.message));
		}
	}

	// start a phrase when speech is heard, keeping the frames before it, and end it after enough silence or once it runs too long
	follow(samples: Float32Array, chance: number): void {
		if (this.phrase) {
			this.phrase.push(samples);
			this.quiet = chance < silent ? this.quiet + 1 : 0;
			if (this.quiet >= endAfter || this.phrase.length >= longest) {
				this.finish(this.phrase.slice(0, this.phrase.length - this.quiet + 2));
			}
		} else if (chance >= speaking) {
			this.phrase = [...this.recent, samples];
			this.quiet = 0;
			this.onHearing("…");
		} else {
			this.recent = [...this.recent.slice(1 - before), samples];
		}
	}

	// write a phrase down after any before it, giving it once written unless listening has paused or stopped since
	finish(frames: Float32Array[]): void {
		const audio = new Float32Array(frames.length * frames[0].length);
		frames.forEach((part, i) => audio.set(part, i * part.length));
		this.phrase = null;
		this.recent = [];
		this.writing = this.writing.then(() => transcribe!(audio)).then(text => {
			this.onHearing("");
			if (text && this.active && !this.paused) {
				this.onHeard(text);
			}
		}, (error: Error) => this.fail(error.message));
	}

	fail(error: string): void {
		this.active = false;
		this.onFailed(error);
	}

	async start(): Promise<void> {
		await this.open();
		this.active = true;
		this.resume();
	}

	stop(): void {
		this.active = false;
		this.drop();
	}

	pause(): void {
		this.paused = true;
		this.drop();
	}

	resume(): void {
		this.paused = false;
	}

	// forget the phrase being said, as one begun before the computer spoke isn't taken
	drop(): void {
		this.phrase = null;
		this.recent = [];
		this.onHearing("");
	}
}

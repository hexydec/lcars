import { context } from "./audio.ts";

type RecognitionResult = {
	isFinal: boolean;
	0: { transcript: string };
};

type RecognitionEvent = Event & {
	resultIndex: number;
	results: ArrayLike<RecognitionResult>;
};

type RecognitionErrorEvent = Event & {
	error: string;
	message?: string;
};

type Recognition = EventTarget & {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	processLocally?: boolean;
	start(): void;
	stop(): void;
	abort(): void;
};

type Availability = "unavailable" | "downloadable" | "downloading" | "available";

type LanguageOptions = { langs: string[]; processLocally: boolean };

type RecognitionConstructor = (new () => Recognition) & {
	available?: (options: LanguageOptions) => Promise<Availability>;
	install?: (options: LanguageOptions) => Promise<boolean>;
};

const speechWindow = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;

export const supported = Constructor !== undefined;

// languages to try, in order, for on-device recognition
const languages = ["en-GB", "en-US", "en"];

// find a language the browser can recognise on this device, installing its model when it can be downloaded;
// must be called from a click, as installing needs one
export async function prepare(report: (message: string) => void): Promise<string | null> {
	if (Constructor?.available && Constructor.install) {
		for (const lang of languages) {
			const status = await Constructor.available({ langs: [lang], processLocally: true });
			if (status === "available") {
				return lang;
			} else if (status === "downloadable" || status === "downloading") {
				report(`Installing the ${lang} speech recognition model`);
				if (await Constructor.install({ langs: [lang], processLocally: true })) {
					return lang;
				}
				report(`Installing the ${lang} speech recognition model failed`);
			}
		}
		report("No on-device speech recognition language is available. Check Settings, Firefox AI");
		return null;
	}
	return languages[0];
}

// how often the microphone level is measured, in milliseconds
const frame = 100;

// continuous speech recognition that can be paused while the computer is busy; Firefox ends each phrase itself
export class Listener {
	active = false;
	paused = false;
	running = false;
	recognition: Recognition;
	meter: AnalyserNode | null = null;
	samples = new Float32Array(1024);
	onLevel: (level: number) => void;

	constructor(onHeard: (transcript: string) => void, onHearing: (transcript: string) => void, onFailed: (error: string) => void, onLevel: (level: number) => void) {
		this.recognition = new Constructor!();
		this.recognition.continuous = true;
		this.recognition.interimResults = true;
		this.recognition.processLocally = true;

		// show words as they are recognised, and deliver each final phrase
		this.recognition.addEventListener("result", event => {
			const { resultIndex, results } = event as RecognitionEvent;
			for (let i = resultIndex; i < results.length; i++) {
				if (results[i].isFinal) {
					onHearing("");
					onHeard(results[i][0].transcript);
				} else {
					onHearing(results[i][0].transcript);
				}
			}
		});

		// keep listening until switched off or paused
		this.recognition.addEventListener("end", () => {
			this.running = false;
			this.begin();
		});

		// silence ends a session and is restarted; errors it cannot recover from stop listening and are reported
		this.recognition.addEventListener("error", event => {
			const { error, message } = event as RecognitionErrorEvent;
			if (error !== "no-speech" && error !== "aborted") {
				this.active = false;
				onFailed(`${error}${message ? `: ${message}` : ""}`);
			}
		});

		this.onLevel = onLevel;

		// TEMPORARY: log every recognition event to the console while diagnosing recognition
		["start", "audiostart", "soundstart", "speechstart", "speechend", "soundend", "audioend", "result", "nomatch", "error", "end"].forEach(name => this.recognition.addEventListener(name, event => {
			const { results, resultIndex, error, message } = event as RecognitionEvent & RecognitionErrorEvent;
			const heard = results ? Array.from(results).slice(resultIndex).map(result => `${result.isFinal ? "final" : "interim"}: "${result[0].transcript}"`).join(", ") : "";
			console.log(`[recognition] ${name}`, heard, error ?? "", message ?? "", `active=${this.active} paused=${this.paused} running=${this.running}`);
		}));
	}

	// measure the microphone, so the interface can show whether it is hearing anything
	async listenToLevel(): Promise<void> {
		if (!this.meter) {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			this.meter = context.createAnalyser();
			this.meter.fftSize = this.samples.length;
			context.createMediaStreamSource(stream).connect(this.meter);
			setInterval(() => this.measure(), frame);
		}
	}

	measure(): void {
		this.meter!.getFloatTimeDomainData(this.samples);
		const peak = this.samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);
		this.onLevel(this.active && !this.paused ? peak : 0);
	}

	async start(lang: string): Promise<void> {
		this.recognition.lang = lang;
		this.active = true;
		await this.listenToLevel();
		this.resume();
	}

	stop(): void {
		this.active = false;
		this.recognition.abort();
	}

	pause(): void {
		this.paused = true;
		this.recognition.abort();
	}

	resume(): void {
		this.paused = false;
		this.begin();
	}

	// start a recognition session unless one is already starting or running, which it is from start() until its end event
	begin(): void {
		if (this.active && !this.paused && !this.running) {
			this.running = true;
			this.recognition.start();
		}
	}
}

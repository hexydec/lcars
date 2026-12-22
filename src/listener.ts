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

// return the command after the wake word, "" for the wake word alone, or null when it was not said
export function wake(transcript: string): string | null {
	const match = /^\s*(?:hey\s+)?computer\b[\s,.:;!?]*(.*)$/i.exec(transcript);
	return match ? match[1].trim() : null;
}

const codePattern = /\bauthori[sz](?:ation|e)\b.*$/is;

// whether the user is giving an authorisation code, on its own or with a command, as in "initiate self-destruct, authorisation Picard four seven alpha"
export function hasCode(text: string): boolean {
	return codePattern.test(text);
}

// what was said with the code hidden
export function maskCode(text: string): string {
	return text.replace(codePattern, "authorisation ••••••••");
}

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
		this.recognition.addEventListener("start", () => {
			this.running = true;
		});
		this.recognition.addEventListener("end", () => {
			this.running = false;
			if (this.active && !this.paused) {
				this.recognition.start();
			}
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
		this.onLevel(this.active ? peak : 0);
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
		if (this.active && !this.running) {
			this.recognition.start();
		}
	}
}

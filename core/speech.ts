import type { InferenceSession } from "onnxruntime-web/webgpu";
import config from "./config.ts";
import { download, type Progress } from "./downloads.ts";
import { load, runtime, type Model } from "./models.ts";
import { forSpeech, sentenceBreak } from "./spoken.ts";

// the computer's voice and the others in the config, such as a character in a mission: Piper voices run in the browser, each text
// turned into eSpeak phonemes, then their ids, which the voice's model turns into audio, given back as WAV

// a voice's settings, from the JSON beside its model: its eSpeak language, the id of each phoneme, its rate and how it speaks
type VoiceConfig = {
	espeak: { voice: string };
	phoneme_id_map: Record<string, number[]>;
	audio: { sample_rate: number };
	inference: { noise_scale: number; length_scale: number; noise_w: number };
};

// a voice's model and its settings
type Voice = { session: InferenceSession; settings: VoiceConfig };

// a voice: not loaded, loading, failed, loaded and silent, or busy with texts to say, each voiced after the one before it, the last
// of them finishing the chain
type Engine = Model<Voice> | { state: "busy"; model: Voice; texts: number; last: Promise<unknown> };

// every voice by name, the computer's from piper.model and the others from piper.voices
export const voices: Record<string, string> = { computer: config.piper.model, ...config.piper.voices };

const engines = new Map<string, Engine>();

// letters or digits, without which a piece of text has nothing to say
export const sayable = /[\p{L}\p{N}]/u;

// the silence between sentences, in seconds, as Piper leaves
const sentenceSilence = 0.2;

// punctuation the voice pauses at, which the phonemiser leaves out, so it is put back between the phonemes of the words around it
const pauses = /([.,!?:;]+)/;

// a voice by name, not loaded until it is first loaded
function engine(name: string): Engine {
	return engines.get(name) ?? { state: "unloaded" };
}

// the one place a voice changes, the lines voiced ahead of time moving on, as a voice loading or falling silent may free them
function become(name: string, next: Engine): void {
	engines.set(name, next);
	advance(ahead.lines, ahead.replies);
}

// download a voice, or read it from the cache, and load it, reporting the download's progress, unless it is loaded or loading already;
// piper.inference changes how it speaks, such as its speed, over the settings downloaded with it
export function loadVoice(name: string, progress: Progress = () => {}): Promise<void> {
	const current = engine(name);
	return current.state === "busy" ? Promise.resolve() : load(current, next => become(name, next), () => Promise.all([
		runtime(),
		download(voices[name], progress),
		download(`${voices[name]}.json`).then(bytes => JSON.parse(new TextDecoder().decode(bytes)) as VoiceConfig)
	]).then(([{ ort }, model, settings]) => ort.InferenceSession.create(new Uint8Array(model)).then(session => ({ session, settings: { ...settings, inference: { ...settings.inference, ...config.piper.inference[name] } } })))).then(() => undefined);
}

// whether a voice is loaded, as missions name the voices they use
export function hasVoice(name: string): boolean {
	return ["loaded", "busy"].includes(engine(name).state);
}

// whether a voice is loaded, loading or failed, for the diagnostic
export function voiceState(name: string): Engine["state"] {
	return engine(name).state;
}

// a sentence's phoneme ids: the start, each phoneme followed by the pad, then the end, as Piper writes them
function phonemeIds(settings: VoiceConfig, text: string): Promise<number[]> {
	const map = settings.phoneme_id_map;
	return import("phonemizer")
		.then(({ phonemize }) => Promise.all(text.split(pauses).filter(part => part.trim()).map(part => pauses.test(part) ? Promise.resolve(part) : phonemize(part, settings.espeak.voice).then(words => " " + words.join(" ")))))
		.then(parts => [...map["^"], ...map["_"], ...[...parts.join("").trim()].flatMap(phoneme => map[phoneme] ? [...map[phoneme], ...map["_"]] : []), ...map["$"]]);
}

// one sentence's audio samples
function sentence(voice: Voice, text: string): Promise<Float32Array> {
	const { noise_scale, length_scale, noise_w } = voice.settings.inference;
	return Promise.all([runtime(), phonemeIds(voice.settings, text)]).then(([{ ort }, ids]) => voice.session.run({
		input: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
		input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
		scales: new ort.Tensor("float32", Float32Array.from([noise_scale, length_scale, noise_w]), [3])
	})).then(output => output[voice.session.outputNames[0]].data as Float32Array);
}

// samples as a 16-bit mono WAV file
function wav(samples: Float32Array, rate: number): ArrayBuffer {
	const view = new DataView(new ArrayBuffer(44 + samples.length * 2)),
			text = (at: number, value: string) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
	text(0, "RIFF");
	view.setUint32(4, 36 + samples.length * 2, true);
	text(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, samples.length * 2, true);
	samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
	return view.buffer;
}

// speak text as WAV, with units and symbols written out as words, a sentence at a time with a pause between, after anything the voice
// is already saying
export function synthesise(text: string, voiceName: string = "computer"): Promise<ArrayBuffer> {
	const current = engine(voiceName);
	if (current.state === "loaded" || current.state === "busy") {
		const voice = current.model,
				rate = voice.settings.audio.sample_rate,
				gap = new Float32Array(Math.round(rate * sentenceSilence)),
				done = (current.state === "busy" ? current.last : Promise.resolve()).then(() => forSpeech(text).split(sentenceBreak).filter(part => sayable.test(part)).reduce<Promise<Float32Array[]>>((chain, part) => chain.then(so => sentence(voice, part).then(samples => [...so, ...so.length ? [gap] : [], samples])), Promise.resolve([])))
					.then(parts => {
						const whole = new Float32Array(parts.reduce((total, part) => total + part.length, 0));
						parts.reduce((at, part) => {
							whole.set(part, at);
							return at + part.length;
						}, 0);
						return wav(whole, rate);
					});
		become(voiceName, { state: "busy", model: voice, texts: (current.state === "busy" ? current.texts : 0) + 1, last: done.catch(() => null).finally(() => said(voiceName)) });
		return done;
	}
	return Promise.reject(new Error(`The ${voiceName} voice is not loaded`));
}

// a voice has said one of its texts, falling silent once it has said them all
function said(voiceName: string): void {
	const current = engine(voiceName);
	if (current.state === "busy") {
		become(voiceName, current.texts > 1 ? { ...current, texts: current.texts - 1 } : { state: "loaded", model: current.model });
	}
}

// sentences the computer says often, voiced once and kept, so they play without waiting for the voice
const stock = [
	"Processing.", "Acknowledged.", "Working.", "Unable to comply.", "Warning: the request could not be completed.",
	"Authorisation required.", "Authorisation accepted.", "Authorisation code rejected.", "Authorisation cancelled.", "Authorisation failed.", "Restricted access is locked.", "No request is awaiting authorisation.", "Self-destruct sequence has been terminated.", "Unable to comply. Self-destruct sequence in progress.", "No self-destruct sequence is active.",
	"Recording.", "Personal log closed.",
	"Red alert.", "Yellow alert.", "Blue alert.", "Standing down.", "Shields raised.", "Shields lowered.", "Shields are already raised.", "Shields are already lowered.",
	"Mission aborted.", "Mission complete.", "Mission failed. The ship was destroyed.", "No mission is in progress.", "No suggestions at this time.", "On screen.", "Viewer off.", "Normal view.",
	"Warning: hull failure.", "Warning: hull integrity critical.", "Repairs are complete. All systems are operational.", "Repair crews dispatched. I will tell you when repairs are complete.", "There is no damage to repair.",
	"Warning: shields have failed.", "Warning: warp drive is offline. Dropping out of warp.", "Warning: warp drive is offline.", "Warning: impulse engines are offline. All stop.", "Warning: impulse engines are offline.", "Warning: weapons are offline.", "Warning: shield generator is offline. Shields are down.", "Warning: sensors are offline.", "Warning: communications are offline.", "Warning: structural integrity field is offline.",
	"Warp drive is back online.", "Impulse engines are back online.", "Weapons are back online.", "Shield generator is back online.", "Sensors are back online.", "Communications are back online.", "Structural integrity field is back online.",
	"Unable to comply. Warp drive is offline.", "Unable to comply. Impulse engines are offline.", "Unable to comply. Shield generator is offline.", "Unable to comply. Sensors are offline.", "Unable to comply. Communications are offline.", "Unable to comply. Structural integrity field is offline.",
	"Diverting power to the structural integrity field.", "The structural integrity field is already at maximum.", "Structural integrity field at normal power.", "The structural integrity field is at normal power.",
	"Phasers and photon torpedoes are ready.", "Weapons are offline.", "There is no target.", "Unable to comply. Weapons are offline.",
	"Shield harmonics rotated.", "Unable to comply. Shields are lowered.", "Phaser frequencies remodulated.", "There is no one to hail.", "There is no response.", "Mission failed. The ship was captured.", "No new messages.", "There are no messages.", "Messages cleared.", "Star chart.",
	"Timer set.", "Reminder set.", "Timer cancelled.", "Reminder cancelled.", "Timer complete."
];

// names the interface asks for fixed phrases by
const named: Record<string, string> = { processing: "Processing.", warning: "Warning: the request could not be completed." };

// lines that will be said again, such as a mission's, kept like the stock sentences, by voice, up to the most kept, the oldest let go
const fixed = new Set<string>(),
		keptAtMost = 500;

// the cache the voiced lines are kept in, each under its voice's file and a hash of the words said, so another voice, or another way
// of saying them, voices them afresh
const voicedCache = "lcars-voiced",
		kept = new Map<string, Promise<ArrayBuffer>>();

// where a line is kept in the cache, which takes only web addresses
function cachedAt(text: string, voiceName: string): Promise<string> {
	return crypto.subtle.digest("SHA-1", new TextEncoder().encode(forSpeech(text))).then(hash => `${location.origin}/voiced/${voices[voiceName].split("/").at(-1)}/${[...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("")}.wav`);
}

// a line from the cache, or voiced and kept there
function stored(text: string, voiceName: string): Promise<ArrayBuffer> {
	return Promise.all([caches.open(voicedCache), cachedAt(text, voiceName)]).then(([cache, url]) => cache.match(url).then(saved => saved
		? saved.arrayBuffer()
		: synthesise(text, voiceName).then(audio => cache.put(url, new Response(audio, { headers: { "Content-Type": "audio/wav" } })).then(() => audio))));
}

// voice a sentence, from the cache when it is a stock sentence or a line kept to be said again
export function voice(text: string, voiceName: string = "computer"): Promise<ArrayBuffer> {
	const key = `${voiceName}\n${text}`;
	if ((voiceName === "computer" && stock.includes(text)) || fixed.has(key)) {
		if (!kept.has(key)) {
			kept.set(key, stored(text, voiceName).catch((error: Error) => {
				kept.delete(key);
				throw error;
			}));
		}
		return kept.get(key)!.then(audio => audio.slice(0));
	}
	return synthesise(text, voiceName);
}

// keep a line to be said again, whole as it is pushed to the interface and by sentence as replies are voiced, returning them
export function keep(text: string, voiceName: string = "computer"): string[] {
	const lines = [...new Set([text.trim(), ...text.split(sentenceBreak).map(line => line.trim())])].filter(line => sayable.test(line));
	lines.forEach(line => {
		fixed.delete(`${voiceName}\n${line}`);
		fixed.add(`${voiceName}\n${line}`);
	});

	// let go of the lines kept longest ago, and their audio
	[...fixed].slice(0, -keptAtMost).forEach(key => {
		fixed.delete(key);
		kept.delete(key);
	});
	return lines;
}

// a line to voice ahead of time, in a voice
type Line = { text: string; voiceName: string };

// voicing lines ahead of time, so they never hold up what is said now: nothing waiting; lines held back while a reply is given, while
// a voice is speaking, or until a waiting line's voice is loaded; or a line being voiced; every state keeps the lines waiting, in order,
// and how many replies are being given
type Ahead =
	| { state: "empty"; lines: Line[]; replies: number }
	| { state: "replying"; lines: Line[]; replies: number }
	| { state: "speaking"; lines: Line[]; replies: number }
	| { state: "unloaded"; lines: Line[]; replies: number }
	| { state: "preparing"; line: Line; lines: Line[]; replies: number };

let ahead: Ahead = { state: "empty", lines: [], replies: 0 };

// the one place lines voiced ahead of time move on, whenever the lines, the replies or a voice change: while a line is voiced the rest
// wait for it, and otherwise the first line whose voice is loaded is voiced once no reply is being given and no voice is speaking, as
// the voices share one runtime
function advance(lines: Line[], replies: number, voicing: Line | null = ahead.state === "preparing" ? ahead.line : null): void {
	const ready = lines.find(line => engine(line.voiceName).state === "loaded");
	if (voicing) {
		ahead = { state: "preparing", line: voicing, lines, replies };
	} else if (!lines.length) {
		ahead = { state: "empty", lines, replies };
	} else if (replies) {
		ahead = { state: "replying", lines, replies };
	} else if ([...engines.values()].some(voice => voice.state === "busy")) {
		ahead = { state: "speaking", lines, replies };
	} else if (!ready) {
		ahead = { state: "unloaded", lines, replies };
	} else {
		ahead = { state: "preparing", line: ready, lines: lines.filter(line => line !== ready), replies };
		voice(ready.text, ready.voiceName)
			.catch((error: Error) => console.error(`Unable to voice a line ahead of time: ${error.message}`))
			.finally(() => advance(ahead.lines, ahead.replies, null));
	}
}

// hold back lines voiced ahead of time while a reply is given, until the returned function is called once it has been voiced
export function replyStarted(): () => void {
	advance(ahead.lines, ahead.replies + 1);
	return () => advance(ahead.lines, ahead.replies - 1);
}

// keep a line to be said later, such as on arriving somewhere, and voice it whole once the voice is free, behind anything said now, so
// it plays at once when it is said
export function prepareLater(text: string, voiceName: string = "computer"): void {
	keep(text, voiceName);
	advance([...ahead.lines, { text, voiceName }], ahead.replies);
}

// keep a line and voice it ahead of time, whole and one sentence after another, so live speech waits for one at most
export function prepareLine(text: string, voiceName: string = "computer"): void {
	advance([...ahead.lines, ...keep(text, voiceName).map(line => ({ text: line, voiceName }))], ahead.replies);
}

// a fixed phrase by name, for the interface
export function phrase(name: string): Promise<ArrayBuffer> | null {
	return Object.hasOwn(named, name) ? voice(named[name]) : null;
}

// voice every stock sentence one after another, reading those voiced on an earlier visit from the cache, reporting how many are done
export function voiceStock(progress: Progress = () => {}): Promise<void> {
	progress(0, stock.length);
	return stock.reduce((chain, text, i) => chain.then(() => voice(text)).then(() => progress(i + 1, stock.length)), Promise.resolve());
}

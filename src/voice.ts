import { phrase as voicePhrase } from "../core/speech.ts";
import { context, master, play } from "./audio.ts";

// console timbre: trim the low end, lift the presence band, add a short metallic echo
const highpass = new BiquadFilterNode(context, { type: "highpass", frequency: 180 });
const presence = new BiquadFilterNode(context, { type: "peaking", frequency: 2800, Q: 0.8, gain: 4 });
const echo = new DelayNode(context, { delayTime: 0.022 });
const echoLevel = new GainNode(context, { gain: 0.18 });
highpass.connect(presence).connect(master);
presence.connect(echo).connect(echoLevel).connect(master);

// decode a WAV voiced by the computer core
export function decode(wav: ArrayBuffer): Promise<AudioBuffer> {
	return context.decodeAudioData(wav);
}

export function speak(buffer: AudioBuffer): Promise<void> {
	return play(buffer, highpass);
}

// a transmission from someone else: the narrow band of a comms channel, without the console echo
const channelLow = new BiquadFilterNode(context, { type: "highpass", frequency: 300 });
const channelHigh = new BiquadFilterNode(context, { type: "lowpass", frequency: 3400 });
channelLow.connect(channelHigh).connect(master);

export function transmit(buffer: AudioBuffer): Promise<void> {
	return play(buffer, channelLow);
}

// fixed phrases in the computer's voice, voiced once by the computer core
const phrases = new Map<string, Promise<AudioBuffer>>();

export function phrase(name: string): Promise<AudioBuffer> {
	if (!phrases.has(name)) {
		phrases.set(name, voicePhrase(name)!.then(decode).catch((error: Error) => {
			phrases.delete(name);
			throw error;
		}));
	}
	return phrases.get(name)!;
}

import { context, master, play } from "./audio.ts";

// console timbre: trim the low end, lift the presence band, add a short metallic echo
const highpass = new BiquadFilterNode(context, { type: "highpass", frequency: 180 });
const presence = new BiquadFilterNode(context, { type: "peaking", frequency: 2800, Q: 0.8, gain: 4 });
const echo = new DelayNode(context, { delayTime: 0.022 });
const echoLevel = new GainNode(context, { gain: 0.18 });
highpass.connect(presence).connect(master);
presence.connect(echo).connect(echoLevel).connect(master);

// decode a base64 WAV sent by the server
export function decode(wav: string): Promise<AudioBuffer> {
	return context.decodeAudioData(Uint8Array.from(atob(wav), char => char.charCodeAt(0)).buffer);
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

// fixed phrases in the computer's voice, fetched once from the server
const phrases = new Map<string, Promise<AudioBuffer>>();

export function phrase(name: string): Promise<AudioBuffer> {
	if (!phrases.has(name)) {
		phrases.set(name, fetch("/api/phrase?name=" + encodeURIComponent(name)).then(response => response.arrayBuffer()).then(data => context.decodeAudioData(data)));
	}
	return phrases.get(name)!;
}

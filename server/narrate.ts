import { broadcast, connected } from "./events.ts";
import { hasVoice, keep, voice } from "./speech.ts";

// speech pushed to the browser in order, as each takes a moment to voice
let pushing = Promise.resolve();

// speak in the browser outside a reply, after an optional sound, in the computer's voice or another set up in the config,
// or play an audio clip from the missions folder; a message played from comms gives who it is from; it is voiced only while a browser listens
export function push(text: string, sound: string | null = null, speaker: string | null = null, clip: string | null = null, from: string | null = null): void {
	const named = speaker !== null && hasVoice(speaker) ? speaker : null;
	keep(text, named ?? "computer");
	if (connected()) {
		pushing = pushing.then(async () => {
			const wav = text ? (await voice(text, named ?? "computer")).toString("base64") : "";
			broadcast({ type: "speech", text, wav, sound, voice: named, clip, from });
		}).catch((error: Error) => console.error(`Pushed speech failed: ${error.message}`));
	}
}

// run something once everything pushed so far has been sent
export function afterPushed(action: () => void): void {
	pushing = pushing.then(action);
}

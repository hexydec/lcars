export const context = new AudioContext();

// master volume, used for muting
export const master = context.createGain();
master.connect(context.destination);

// sounds playing now, so a cancelled command can be cut short
const sources = new Set<AudioBufferSourceNode>();

export async function load(url: string): Promise<AudioBuffer> {
	const response = await fetch(url);
	return context.decodeAudioData(await response.arrayBuffer());
}

// play a buffer once into a destination, resolving when it finishes
export function play(buffer: AudioBuffer, destination: AudioNode = master): Promise<void> {
	const source = context.createBufferSource();
	source.buffer = buffer;
	source.connect(destination);
	sources.add(source);
	return new Promise(resolve => {
		source.addEventListener("ended", () => {
			sources.delete(source);
			resolve();
		}, { once: true });
		source.start();
	});
}

// stop every sound playing, each resolving as though it had finished
export function silence(): void {
	sources.forEach(source => source.stop());
}

export function setMuted(muted: boolean): void {
	master.gain.value = muted ? 0 : 1;
}

// sound may only start once the page is pressed, so the first press or key anywhere starts it
["pointerdown", "keydown"].forEach(name => document.addEventListener(name, () => context.resume(), { once: true }));

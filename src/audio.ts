export const context = new AudioContext();

// master volume, used for muting
export const master = context.createGain();
master.connect(context.destination);

export async function load(url: string): Promise<AudioBuffer> {
	const response = await fetch(url);
	return context.decodeAudioData(await response.arrayBuffer());
}

// play a buffer once into a destination, resolving when it finishes
export function play(buffer: AudioBuffer, destination: AudioNode = master): Promise<void> {
	const source = context.createBufferSource();
	source.buffer = buffer;
	source.connect(destination);
	return new Promise(resolve => {
		source.addEventListener("ended", () => resolve(), { once: true });
		source.start();
	});
}

export function setMuted(muted: boolean): void {
	master.gain.value = muted ? 0 : 1;
}

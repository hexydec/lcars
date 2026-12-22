import { writeFile } from "node:fs/promises";
import path from "node:path";

type Tone = {
	frequency: number;
	duration: number;
	gap: number;
};

const rate = 22050;
const volume = 0.25;
const fade = 0.005;
const out = path.resolve(import.meta.dirname, "..", "public", "sounds");

// small seeded random generator so the sounds are reproducible
function random(seed: number): () => number {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296;
		return seed / 4294967296;
	};
}

// render a sequence of sine tones to 16-bit samples
function render(tones: Tone[]): Int16Array {
	const length = Math.round(tones.reduce((total, tone) => total + tone.duration + tone.gap, 0) * rate);
	const samples = new Int16Array(length);
	let offset = 0;
	for (const tone of tones) {
		const count = Math.round(tone.duration * rate);
		for (let i = 0; i < count; i++) {
			const t = i / rate;
			const envelope = Math.min(1, t / fade, (tone.duration - t) / fade);
			samples[offset + i] = Math.round(Math.sin(2 * Math.PI * tone.frequency * t) * envelope * volume * 32767);
		}
		offset += Math.round((tone.duration + tone.gap) * rate);
	}
	return samples;
}

// wrap samples in a mono WAV header
function wav(samples: Int16Array): Buffer {
	const header = Buffer.alloc(44);
	header.write("RIFF", 0);
	header.writeUInt32LE(36 + samples.byteLength, 4);
	header.write("WAVEfmt ", 8);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(rate, 24);
	header.writeUInt32LE(rate * 2, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write("data", 36);
	header.writeUInt32LE(samples.byteLength, 40);
	return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

// processing loop: a run of short bleeps at random pitches
const next = random(1701);
const pitches = [880, 1046, 1174, 1318, 1568, 1760, 2093, 2349];
const processing: Tone[] = Array.from({ length: 28 }, () => ({
	frequency: pitches[Math.floor(next() * pitches.length)],
	duration: 0.05 + next() * 0.03,
	gap: 0.012 + next() * 0.02
}));

// acknowledge chirp: two rising tones
const acknowledge: Tone[] = [
	{ frequency: 1318, duration: 0.06, gap: 0.015 },
	{ frequency: 1975, duration: 0.09, gap: 0 }
];

await writeFile(path.join(out, "processing.wav"), wav(render(processing)));
await writeFile(path.join(out, "acknowledge.wav"), wav(render(acknowledge)));
console.log(`Sounds written to ${out}`);

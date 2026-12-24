// generates the ship's continuous sounds away from the page, as it takes a moment: sent the sample rate and which sound, it sends
// back the two channels

// the power at points across each sound's spectrum, in decibels at a frequency in hertz: the engines' hum, mostly a deep rumble
// falling away steeply above 300 Hz, and the roar of a wormhole's conduit, a rushing wind loudest from 200 to 700 Hz with a hiss above
const spectra: Record<Drone, [number, number][]> = {
	hum: [
		[24, -15.2], [35, -18.6], [45, -22.8], [55, -19.7], [69, -20.2], [89, -28.0], [112, -32.2], [141, -33.7], [179, -33.7], [224, -36.8],
		[281, -41.2], [355, -45.7], [447, -56.9], [561, -63.2], [710, -70.5], [894, -76.5], [1118, -82.6], [1414, -85.2], [1789, -88.3],
		[2236, -92.2], [2806, -95.2], [3550, -98.0], [4472, -102.2], [5612, -106.4], [7099, -108.1], [8944, -109.8], [12649, -112.5]
	],
	conduit: [
		[30, -34], [45, -28], [70, -24], [110, -20], [170, -16], [250, -13], [400, -12], [650, -13], [1000, -17], [1600, -22], [2500, -27],
		[4000, -31], [6300, -37], [10000, -45], [16000, -56]
	]
};

export type Drone = "hum" | "conduit";

// how fast a sound falls away below its lowest point, in decibels an octave
const subsonic = 24;

// how many samples a sound runs for before it repeats, a power of 2 for the Fourier transform: about 11 seconds
const length = 2 ** 19;

// how much of its sound the two channels share, so a sound is wide without being split
const shared = 0.6;

// how loud a sound is generated, as the root mean square of its samples
const loudness = 0.2;

// the power at a frequency on a spectrum, in decibels, along straight lines between its points on a logarithmic scale of frequency
function level(spectrum: [number, number][], hz: number): number {
	const next = spectrum.findIndex(([frequency]) => frequency > hz);
	if (next === 0) {
		return spectrum[0][1] + subsonic * Math.log2(hz / spectrum[0][0]);
	} else if (next === -1) {
		return spectrum.at(-1)![1];
	}
	const [[from, low], [to, high]] = [spectrum[next - 1], spectrum[next]];
	return low + (high - low) * Math.log(hz / from) / Math.log(to / from);
}

// an inverse Fourier transform in place, of real and imaginary parts
function inverse(re: Float64Array, im: Float64Array): void {
	const n = re.length;

	// put the values in bit-reversed order
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) {
			j ^= bit;
		}
		j ^= bit;
		if (i < j) {
			const real = re[i];
			re[i] = re[j];
			re[j] = real;
			const imaginary = im[i];
			im[i] = im[j];
			im[j] = imaginary;
		}
	}

	// combine them in ever larger blocks
	for (let size = 2; size <= n; size *= 2) {
		const half = size / 2;
		for (let k = 0; k < half; k++) {
			const cos = Math.cos(2 * Math.PI * k / size);
			const sin = Math.sin(2 * Math.PI * k / size);
			for (let a = k; a < n; a += size) {
				const b = a + half;
				const x = re[b] * cos - im[b] * sin;
				const y = re[b] * sin + im[b] * cos;
				re[b] = re[a] - x;
				im[b] = im[a] - y;
				re[a] += x;
				im[a] += y;
			}
		}
	}
}

// noise shaped to the spectrum, each frequency at its power with a random phase, some of it shared by the two channels, turned into
// sound that repeats seamlessly as it loops; both channels come from one transform, the left as its real part and the right as its
// imaginary part
function generate(rate: number, spectrum: [number, number][]): [Float32Array, Float32Array] {
	const re = new Float64Array(length);
	const im = new Float64Array(length);
	for (let k = 1; k < length / 2; k++) {
		const amplitude = 10 ** (level(spectrum, k * rate / length) / 20);
		const common = Math.random() * 2 * Math.PI;
		const left = Math.random() * 2 * Math.PI;
		const right = Math.random() * 2 * Math.PI;
		const [leftRe, leftIm] = [amplitude * (Math.cos(left) + shared * Math.cos(common)), amplitude * (Math.sin(left) + shared * Math.sin(common))];
		const [rightRe, rightIm] = [amplitude * (Math.cos(right) + shared * Math.cos(common)), amplitude * (Math.sin(right) + shared * Math.sin(common))];

		// each channel's frequencies mirrored as their conjugates above half the length, so each comes out as real sound
		re[k] = leftRe - rightIm;
		im[k] = leftIm + rightRe;
		re[length - k] = leftRe + rightIm;
		im[length - k] = rightRe - leftIm;
	}
	inverse(re, im);
	const power = re.reduce((sum, sample) => sum + sample * sample, 0) + im.reduce((sum, sample) => sum + sample * sample, 0);
	const scale = loudness / Math.sqrt(power / (2 * length));
	return [Float32Array.from(re, sample => sample * scale), Float32Array.from(im, sample => sample * scale)];
}

addEventListener("message", (event: MessageEvent<{ rate: number; sound: Drone }>) => {
	const channels = generate(event.data.rate, spectra[event.data.sound]);
	postMessage(channels, { transfer: channels.map(channel => channel.buffer) });
});

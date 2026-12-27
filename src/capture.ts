// an audio worklet that takes the microphone down to the 16 kHz the voice activity model and speech recognition read, passing it on to
// the page in frames of 512 samples, the voice activity model's size

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => object): void;
declare class AudioWorkletProcessor {
	port: MessagePort;
}

// the rate the models read, and the samples in each frame passed on
const rate = 16000,
		frame = 512;

class Capture extends AudioWorkletProcessor {
	step = sampleRate / rate;
	position = 0;
	previous = 0;
	filled = 0;
	out = new Float32Array(frame);

	// each input sample block, read at the models' rate between its samples, passing on each frame once it is full
	process(inputs: Float32Array[][]): boolean {
		const input = inputs[0]?.[0];
		if (input) {
			while (this.position < input.length) {
				const at = Math.floor(this.position),
						before = at > 0 ? input[at - 1] : this.previous;
				this.out[this.filled++] = before + (input[at] - before) * (this.position - at);
				this.position += this.step;
				if (this.filled === frame) {
					this.port.postMessage(this.out);
					this.out = new Float32Array(frame);
					this.filled = 0;
				}
			}
			this.position -= input.length;
			this.previous = input[input.length - 1];
		}
		return true;
	}
}

registerProcessor("capture", Capture);

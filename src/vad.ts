// the voice activity model, run on its own away from the page, so a busy page or the other models' runs never hold up the microphone:
// sent the model, it says once it is ready, then sent each frame with its listening session, it sends it back with how likely it is
// speech, one after another
import * as ort from "onnxruntime-web/webgpu";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

export type Frame = { session: number; samples: Float32Array };
export type Judged = Frame & { chance: number };
export type ToVad = { model: ArrayBuffer } | Frame;
export type FromVad = { ready: true } | { failed: string } | Judged;

// the rate the model reads
const rate = 16000;

// the runtime's WASM served with the page, on this worker's own thread
ort.env.wasm.wasmPaths = { wasm };
ort.env.wasm.numThreads = 1;

// the model once loaded, what it remembers of the frames so far, and the frames being judged, each in turn
let session: ort.InferenceSession | null = null,
		state: Float32Array = new Float32Array(256),
		judging = Promise.resolve();

function send(message: FromVad, transfer: Transferable[] = []): void {
	postMessage(message, { transfer });
}

// judge a frame after those before it, the model's state carried from each to the next
function judge(frame: Frame): void {
	judging = judging.then(() => session!.run({
		input: new ort.Tensor("float32", frame.samples, [1, frame.samples.length]),
		state: new ort.Tensor("float32", state, [2, 1, 128]),
		sr: new ort.Tensor("int64", BigInt64Array.from([BigInt(rate)]), [])
	})).then(output => {
		state = output.stateN.data as Float32Array;
		send({ ...frame, chance: (output.output.data as Float32Array)[0] }, [frame.samples.buffer]);
	}, (error: Error) => send({ failed: error.message }));
}

// the model to load, then the frames to judge
addEventListener("message", (event: MessageEvent<ToVad>) => {
	const message = event.data;
	if ("model" in message) {
		ort.InferenceSession.create(new Uint8Array(message.model)).then(made => {
			session = made;
			send({ ready: true });
		}, (error: Error) => send({ failed: error.message }));
	} else {
		judge(message);
	}
});

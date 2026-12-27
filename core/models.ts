import type { InferenceSession } from "onnxruntime-web/webgpu";
import config from "./config.ts";
import type { Progress } from "./downloads.ts";

// the models that run in the browser with transformers.js, downloaded from Hugging Face and kept in its cache: the embedding model
// for memory search, recognising commands and mission talks, and the optional language model for conversation; each reported as it
// downloads, by its files together

// something loaded once, when first wanted, such as a model: not loaded, loading, loaded with what it gives, or failed, so wanting it
// again loads it afresh
export type Model<T> =
	| { state: "unloaded" }
	| { state: "loading"; loaded: Promise<T> }
	| { state: "loaded"; model: T }
	| { state: "failed"; error: Error };

// what a model gives, loaded unless it is loaded or loading already, each change given to the one place its own state changes
export function load<T>(current: Model<T>, change: (next: Model<T>) => void, start: () => Promise<T>): Promise<T> {
	if (current.state === "loaded") {
		return Promise.resolve(current.model);
	} else if (current.state === "loading") {
		return current.loaded;
	} else {
		const loaded = start().then(model => {
			change({ state: "loaded", model });
			return model;
		}, (error: Error) => {
			change({ state: "failed", error });
			throw error;
		});
		change({ state: "loading", loaded });
		return loaded;
	}
}

// turning texts into vectors: the embedding model, or a stand-in in the tests
type Embedder = (texts: string[]) => Promise<number[][]>;

let embedder: Model<Embedder> = { state: "unloaded" };

// the one place the embedding model's state changes
function changeEmbedder(next: Model<Embedder>): void {
	embedder = next;
}

// use something to turn texts into vectors, such as a stand-in in the tests
export function provideEmbedder(given: Embedder): void {
	changeEmbedder({ state: "loaded", model: given });
}

// whether the embedding model is loaded, loading or failed, for the diagnostic
export function embedderState(): Model<Embedder>["state"] {
	return embedder.state;
}

// embed a batch of texts, failing when no embedding model is loaded
export function embed(texts: string[]): Promise<number[][]> {
	return embedder.state === "loaded" ? embedder.model(texts) : Promise.reject(new Error("The embedding model is not loaded"));
}

// the vectors of texts that don't change, such as the commands' examples and a mission's phrases, by text, kept in the browser's cache
// with the model they were made by, so only new texts are embedded
const vectorsAt = "/vectors.json",
		vectorsCache = "lcars-vectors";
let vectors: Model<Map<string, number[]>> = { state: "unloaded" },
		saving = Promise.resolve();

// the kept vectors, read from the cache once, empty when they were made by another model
function keptVectors(): Promise<Map<string, number[]>> {
	return load(vectors, next => {
		vectors = next;
	}, () => caches.open(vectorsCache).then(cache => cache.match(vectorsAt)).then(saved => saved?.json() ?? null)
		.then((saved: { model: string; vectors: Record<string, number[]> } | null) => new Map(saved?.model === config.search.model ? Object.entries(saved.vectors) : [])));
}

// embed texts that don't change, embedding only those not kept already, and keeping the new ones, one save after another, as the
// browser refuses two at once
export function embedKept(texts: string[]): Promise<number[][]> {
	return keptVectors().then(known => {
		const missing = [...new Set(texts.filter(text => !known.has(text)))];
		return (missing.length ? embed(missing) : Promise.resolve([])).then(found => {
			missing.forEach((text, i) => known.set(text, found[i]));
			if (missing.length) {
				saving = saving.then(() => caches.open(vectorsCache))
					.then(cache => cache.put(vectorsAt, Response.json({ model: config.search.model, vectors: Object.fromEntries(known) })))
					.catch((error: Error) => console.error(`Unable to keep the vectors: ${error.message}`));
			}
			return texts.map(text => known.get(text)!);
		});
	});
}

// a model's files reported together: what has arrived of all of them, over all their sizes, as transformers.js reports each file
export function together(progress: Progress): (event: { status: string; file?: string; loaded?: number; total?: number }) => void {
	const files = new Map<string, { loaded: number; total: number }>();
	return event => {
		if (event.status === "progress" && event.file) {
			files.set(event.file, { loaded: event.loaded ?? 0, total: event.total ?? 0 });
			const all = [...files.values()];
			progress(all.reduce((sum, file) => sum + file.loaded, 0), all.reduce((sum, file) => sum + file.total, 0));
		}
	};
}

// the inference runtime and library, loaded once for transformers.js, the voices and the voice activity model together
type Runtime = { ort: typeof import("onnxruntime-web/webgpu"); transformers: typeof import("@huggingface/transformers") };

let inference: Model<Runtime> = { state: "unloaded" };

// every model's runs one after another, ours and transformers.js's alike, as the runtime's worker gives each reply to the run that
// has waited longest, so runs that overlap would be given each other's outputs
function takeTurns(ort: Runtime["ort"]): void {
	const sessions = (ort.InferenceSession as unknown as { prototype: InferenceSession }).prototype,
			run = sessions.run;
	let turn: Promise<unknown> = Promise.resolve();
	sessions.run = function (this: InferenceSession, ...args: Parameters<InferenceSession["run"]>) {
		const mine = turn.then(() => run.apply(this, args));
		turn = mine.catch(() => null);
		return mine;
	} as InferenceSession["run"];
}

// the runtime's WASM served with the page, set before transformers.js loads as it fetches its own unless one is set, its work off the
// main thread on as many threads as the page is allowed, up to four, taking turns
export function runtime(): Promise<Runtime> {
	return load(inference, next => {
		inference = next;
	}, () => Promise.all([import("onnxruntime-web/webgpu"), import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url")]).then(([ort, wasm]) => {
		ort.env.wasm.wasmPaths = { wasm: wasm.default };
		return import("@huggingface/transformers").then(transformers => {
			ort.env.wasm.proxy = true;
			ort.env.wasm.numThreads = crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1;
			takeTurns(ort);
			return { ort, transformers };
		});
	}));
}

// the inference library, once the runtime is set up
export function library(): Promise<typeof import("@huggingface/transformers")> {
	return runtime().then(({ transformers }) => transformers);
}

// download the embedding model, or read it from the cache, and load it
export function loadEmbedder(progress: Progress = () => {}): Promise<void> {
	return load(embedder, changeEmbedder, () => library()
		.then(({ pipeline }) => pipeline("feature-extraction", config.search.model, { dtype: config.search.dtype as "q8", progress_callback: together(progress) }))
		.then((extract): Embedder => texts => extract(texts, { pooling: "mean", normalize: true }).then(tensor => tensor.tolist() as number[][])))
		.then(() => undefined);
}

// whether this browser's graphics can run the language model: WebGPU, with 16-bit floats in its shaders, as the model is unusable in
// fewer bits and too slow on the processor
export function languageModelSupported(): Promise<boolean> {
	const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
	return gpu ? gpu.requestAdapter().then(adapter => Boolean(adapter?.features.has("shader-f16")), () => false) : Promise.resolve(false);
}

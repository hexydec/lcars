// files the browser fetches once and keeps, such as the voices: read from the browser's cache when they are there, or else downloaded,
// reporting how much has arrived, and kept for next time

// how much of a file has arrived, in bytes, and its whole size, 0 when the server doesn't say
export type Progress = (loaded: number, total: number) => void;

function megabytes(bytes: number): string {
	return (bytes / 1e6).toFixed(0);
}

// how much of a download has arrived, in MB, out of its size where known
export function inMegabytes(arrived: number, total: number): string {
	return total ? `${megabytes(arrived)} / ${megabytes(total)} MB` : `${megabytes(arrived)} MB`;
}

// the cache the files are kept in, apart from the one transformers.js keeps its models in
const cacheName = "lcars-downloads";

// a response's body read in pieces, reporting the bytes as they arrive
function readAll(response: Response, progress: Progress): Promise<ArrayBuffer> {
	const total = Number(response.headers.get("Content-Length") ?? 0),
			reader = response.body!.getReader(),
			pieces: Uint8Array[] = [];
	let loaded = 0;
	const next = (): Promise<ArrayBuffer> => reader.read().then(({ done, value }) => {
		if (done) {
			const whole = new Uint8Array(loaded);
			pieces.reduce((at, piece) => {
				whole.set(piece, at);
				return at + piece.length;
			}, 0);
			progress(loaded, loaded);
			return whole.buffer;
		} else {
			pieces.push(value);
			loaded += value.length;
			progress(loaded, total);
			return next();
		}
	});
	return next();
}

// a file's bytes, from the cache or downloaded and cached, failing with the reason when it can't be fetched
export function download(url: string, progress: Progress = () => {}): Promise<ArrayBuffer> {
	return caches.open(cacheName).then(cache => cache.match(url).then(kept => {
		if (kept) {
			return kept.arrayBuffer().then(bytes => {
				progress(bytes.byteLength, bytes.byteLength);
				return bytes;
			});
		} else {
			return fetch(url).then(response => {
				if (response.ok) {
					return readAll(response, progress).then(bytes => cache.put(url, new Response(bytes, { headers: { "Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream" } })).then(() => bytes));
				}
				throw new Error(`${new URL(url).host} returned ${response.status} for ${url.split("/").at(-1)}`);
			});
		}
	}));
}

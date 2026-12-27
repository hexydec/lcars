// the browser's storage, kept in memory for the tests, imported before the computer core as its modules read local storage as they load

// local storage, empty for each run
const kept = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
	configurable: true,
	value: {
		get length() {
			return kept.size;
		},
		key: (i: number) => [...kept.keys()][i] ?? null,
		getItem: (name: string) => kept.get(name) ?? null,
		setItem: (name: string, value: string) => kept.set(name, String(value)),
		removeItem: (name: string) => kept.delete(name),
		clear: () => kept.clear()
	}
});

// the cache, each named one a map of responses by address, each read as a copy as the browser's is
const cached = new Map<string, Map<string, Response>>();
Object.defineProperty(globalThis, "caches", {
	configurable: true,
	value: {
		open: (name: string) => {
			const cache = cached.get(name) ?? new Map<string, Response>();
			cached.set(name, cache);
			return Promise.resolve({
				match: (url: string) => Promise.resolve(cache.get(String(url))?.clone()),
				put: (url: string, response: Response) => {
					cache.set(String(url), response);
					return Promise.resolve();
				},
				delete: (url: string) => Promise.resolve(cache.delete(String(url)))
			});
		}
	}
});

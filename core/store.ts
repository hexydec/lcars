// what the computer keeps between visits, such as the ship, the messages and the settings: each a JSON value under its own name in the
// browser's local storage, read once as a module loads and written whenever it changes

// the names are prefixed, so the computer's values stand apart from anything else served from the same address
const prefix = "lcars.";

// a value as it was last kept, or the one given when nothing is kept under its name
export function stored<T>(name: string, otherwise: T): T {
	const json = localStorage.getItem(prefix + name);
	return json === null ? otherwise : JSON.parse(json);
}

// keep a value under its name, reporting rather than failing when the browser's storage is full
export function store(name: string, value: unknown): void {
	try {
		localStorage.setItem(prefix + name, JSON.stringify(value));
	} catch (error) {
		console.error(`Unable to keep ${name}: ${(error as Error).message}`);
	}
}

// the names of the values kept that start with some text, without the prefix, such as every file in the memory banks
export function storedNames(start: string): string[] {
	return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
		.filter(key => key.startsWith(prefix + start))
		.map(key => key.slice(prefix.length));
}

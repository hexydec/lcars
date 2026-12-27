import bundled from "../memory.json" with { type: "json" };
import config from "./config.ts";
import { store, stored, storedNames } from "./store.ts";

// the memory banks: Markdown files by their paths, the protected ones, such as the core directives, coming with the computer in
// memory.json, and the rest, such as the logs and notes, written by it and kept in the browser

const given: Record<string, string> = bundled;

// what the files the computer writes are kept under, before their paths
const kept = "memory:";

// whether a file is in a protected folder, compared case-insensitively, as the folders in the config may be written either way
export function isProtected(file: string): boolean {
	const top = file.split("/")[0].toLowerCase();
	return config.memory.protected.some(name => name.toLowerCase() === top);
}

const classified = config.memory.classified.toLowerCase();

// classified files need authorisation, and are left out of listings and search
export function isClassified(file: string): boolean {
	const lower = file.toLowerCase();
	return lower === classified || lower.startsWith(classified + "/");
}

// every file in the memory banks but the classified ones, by path, in order
export function memoryFiles(): string[] {
	return [...Object.keys(given), ...storedNames(kept).map(name => name.slice(kept.length))].filter(file => !isClassified(file)).sort();
}

export function readMemory(file: string): Promise<string> {
	const content = Object.hasOwn(given, file) ? given[file] : stored<string | null>(kept + file, null);
	return content === null ? Promise.reject(new Error(`${file} is not in the memory banks`)) : Promise.resolve(content);
}

// add to the end of a file, starting it when there is none, other than in protected memory, which is read-only
export function appendMemory(file: string, content: string): Promise<string> {
	if (!file.endsWith(".md")) {
		return Promise.reject(new Error(`Access denied: ${file} is not a Markdown file`));
	} else if (isProtected(file)) {
		return Promise.reject(new Error(`Access denied: ${file} is in protected memory and is read-only`));
	} else {
		store(kept + file, stored(kept + file, "") + (content.endsWith("\n") ? content : content + "\n"));
		return Promise.resolve(`Appended to ${file}`);
	}
}

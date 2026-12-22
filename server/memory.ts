import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import config from "./config.ts";

export type MemoryNode = {
	name: string;
	path: string;
	type: "dir" | "file";
	protected: boolean;
	children?: MemoryNode[];
};

export const root = path.resolve(import.meta.dirname, "..", config.memory.root);

// convert a full path back to a memory-relative path with forward slashes
function relative(full: string): string {
	return path.relative(root, full).split(path.sep).join("/");
}

// resolve a requested path, which must stay inside the memory root
function resolve(requested: string): string {
	const full = path.resolve(root, requested);
	if (full === root || full.startsWith(root + path.sep)) {
		return full;
	}
	throw new Error(`Access denied: ${requested} is outside the memory banks`);
}

// resolve a requested file path, which must be a Markdown file
function resolveFile(requested: string): string {
	const full = resolve(requested);
	if (full.endsWith(".md")) {
		return full;
	}
	throw new Error(`Access denied: ${requested} is not a Markdown file`);
}

// compared case-insensitively, as the Windows and macOS filesystems are
export function isProtected(full: string): boolean {
	const top = relative(full).split("/")[0].toLowerCase();
	return config.memory.protected.some(name => name.toLowerCase() === top);
}

const classified = config.memory.classified.toLowerCase();

// classified files need authorisation, and are left out of listings, search and the memory browser
export function isClassified(full: string): boolean {
	const rel = relative(full).toLowerCase();
	return rel === classified || rel.startsWith(classified + "/");
}

export function isClassifiedPath(requested: string): boolean {
	return isClassified(path.resolve(root, requested));
}

// resolve a file path that may be written to
function resolveWritable(requested: string): string {
	const full = resolveFile(requested);
	if (!isProtected(full)) {
		return full;
	}
	const rel = relative(full);
	throw new Error(`Access denied: ${rel} is in protected memory and is read-only. If you were saving new information, save it now under data/ instead, e.g. data/${rel.slice(rel.indexOf("/") + 1)}. If the user asked to change protected memory, reply "Unable to comply" and say it is protected`);
}

// build the folder tree below a directory, leaving out classified files unless the directory is itself classified
export async function tree(dir: string = root): Promise<MemoryNode[]> {
	const entries = await readdir(dir, { withFileTypes: true });
	entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
	const nodes: MemoryNode[] = [];
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		const visible = !isClassified(full) || isClassified(dir);
		if (visible && entry.isDirectory()) {
			nodes.push({ name: entry.name, path: relative(full), type: "dir", protected: isProtected(full), children: await tree(full) });
		} else if (visible && entry.name.endsWith(".md")) {
			nodes.push({ name: entry.name, path: relative(full), type: "file", protected: isProtected(full) });
		}
	}
	return nodes;
}

// render a tree as an indented text listing
function listing(nodes: MemoryNode[], depth: number = 0): string {
	return nodes.map(node => {
		const line = "  ".repeat(depth) + node.name + (node.type === "dir" ? "/" : "") + (node.protected ? " (read-only)" : "");
		return node.children ? [line, listing(node.children, depth + 1)].filter(Boolean).join("\n") : line;
	}).join("\n");
}

export async function listMemory(requested: string = ""): Promise<string> {
	return listing(await tree(resolve(requested))) || "(empty)";
}

export function readMemory(requested: string): Promise<string> {
	return readFile(resolveFile(requested), "utf8");
}

// create a new file, refusing to replace one that exists
export async function writeMemory(requested: string, content: string): Promise<string> {
	const full = resolveWritable(requested);
	await mkdir(path.dirname(full), { recursive: true });
	try {
		await writeFile(full, content.endsWith("\n") ? content : content + "\n", { flag: "wx" });
		return `Created ${relative(full)}`;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") {
			throw new Error(`${relative(full)} already exists. Use append_memory to add to it, or edit_memory to change part of it`);
		}
		throw error;
	}
}

// replace one exact passage in a file
export async function editMemory(requested: string, find: string, replace: string): Promise<string> {
	const full = resolveWritable(requested);
	const content = await readFile(full, "utf8");
	const count = content.split(find).length - 1;
	if (count === 0) {
		throw new Error(`The text to replace was not found in ${relative(full)}. Read the file and copy the text exactly`);
	} else if (count > 1) {
		throw new Error(`The text to replace appears ${count} times in ${relative(full)}. Include more of the surrounding text`);
	} else {
		await writeFile(full, content.replace(find, () => replace));
		return `Edited ${relative(full)}`;
	}
}

export async function appendMemory(requested: string, content: string): Promise<string> {
	const full = resolveWritable(requested);
	await mkdir(path.dirname(full), { recursive: true });
	await appendFile(full, content.endsWith("\n") ? content : content + "\n");
	return `Appended to ${relative(full)}`;
}

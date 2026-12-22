import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import config from "./config.ts";
import { readMemory, tree, type MemoryNode } from "./memory.ts";

type Chunk = {
	line: number;
	text: string;
	vector: number[];
};

type Entry = {
	hash: string;
	chunks: Chunk[];
};

type Index = {
	model: string;
	files: Record<string, Entry>;
};

type Hit = {
	file: string;
	line: number;
	text: string;
	score: number;
};

// files included whole in the system prompt
export const promptFiles = ["core/index.md", "data/index.md"];

// logs record what was said, right or wrong, so they are only searched when asked for, never recalled automatically
const logFolder = "data/logs/";

const indexFile =path.resolve(import.meta.dirname, "..", config.search.index);

let cached: Index | null = null;

// read the index from disk, starting afresh when it is missing or built with another model
async function read(): Promise<Index> {
	const stored: Index | null = await readFile(indexFile, "utf8").then(JSON.parse, () => null);
	return stored?.model === config.search.model ? stored : { model: config.search.model, files: {} };
}

async function load(): Promise<Index> {
	cached ??= await read();
	return cached;
}

async function save(index: Index): Promise<void> {
	await mkdir(path.dirname(indexFile), { recursive: true });
	await writeFile(indexFile, JSON.stringify(index));
}

// embed a batch of texts with the Ollama embedding model
async function embed(input: string[]): Promise<number[][]> {
	const response = await fetch(`${config.search.url}/api/embed`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ model: config.search.model, input })
	});
	if (response.ok) {
		const data = await response.json() as { embeddings: number[][] };
		return data.embeddings;
	}
	throw new Error(`Ollama embedding returned ${response.status}: ${await response.text()}`);
}

// split a file into one chunk per content line, each labelled with its file and nearest heading
function chunk(file: string, content: string): Omit<Chunk, "vector">[] {
	const label = file.replace(/\.md$/, "");
	const chunks: Omit<Chunk, "vector">[] = [];
	let heading = "";
	content.split("\n").forEach((raw, i) => {
		const line = raw.trim();
		if (line.startsWith("#")) {
			heading = line.replace(/^#+\s*/, "");
		} else if (line) {
			chunks.push({ line: i + 1, text: `${label}${heading ? " > " + heading : ""}: ${line}` });
		}
	});
	return chunks;
}

function paths(nodes: MemoryNode[]): string[] {
	return nodes.flatMap(node => node.children ? paths(node.children) : [node.path]);
}

// re-embed files whose content has changed and drop files that no longer exist
async function refresh(): Promise<Index> {
	const index = await load();
	const files = paths(await tree());
	let changed = false;
	for (const file of files) {
		const content = await readMemory(file);
		const hash = createHash("sha1").update(content).digest("hex");
		if (index.files[file]?.hash !== hash) {
			const chunks = chunk(file, content);
			const vectors = chunks.length ? await embed(chunks.map(item => item.text)) : [];
			index.files[file] = { hash, chunks: chunks.map((item, i) => ({ ...item, vector: vectors[i] })) };
			changed = true;
		}
	}
	for (const file of Object.keys(index.files).filter(file => !files.includes(file))) {
		delete index.files[file];
		changed = true;
	}
	if (changed) {
		await save(index);
	}
	return index;
}

function cosine(a: number[], b: number[]): number {
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		normA += a[i] * a[i];
		normB += b[i] * b[i];
	}
	return dot / Math.sqrt(normA * normB);
}

// every memory line scored against the query, best first, with exact text matches ranked above the rest
async function rank(query: string): Promise<Hit[]> {
	const index = await refresh();
	const [target] = await embed([query]);
	const needle = query.toLowerCase();
	return Object.entries(index.files)
		.flatMap(([file, entry]) => entry.chunks.map(item => ({
			file,
			line: item.line,
			text: item.text.slice(item.text.indexOf(": ") + 2),
			score: cosine(target, item.vector) + (item.text.toLowerCase().includes(needle) ? 1 : 0)
		})))
		.sort((a, b) => b.score - a.score);
}

// the search_memory tool: the closest lines with their locations
export async function searchMemory(query: string): Promise<string> {
	return (await rank(query))
		.filter(hit => hit.score >= config.search.minScore)
		.slice(0, config.search.results)
		.map(hit => `${hit.file}:${hit.line}: ${hit.text}`)
		.join("\n") || "No matches";
}

// memory recalled automatically for a request, leaving out the logs and the files already in the system prompt:
// the closest lines, except that a short file is given whole, so the model sees all of a list rather than a few of its lines;
// the limit counts what is recalled, so several close lines from one short file do not crowd out the next file
export async function recall(query: string): Promise<string[]> {
	const hits = (await rank(query))
		.filter(hit => hit.score >= config.search.recallScore && !promptFiles.includes(hit.file) && !hit.file.startsWith(logFolder));
	const recalled: string[] = [];
	const whole = new Set<string>();
	for (let i = 0; i < hits.length && recalled.length < config.search.recall; i++) {
		const hit = hits[i];
		if (!whole.has(hit.file)) {
			const content = await readMemory(hit.file);
			if (content.length <= config.search.wholeFile) {
				whole.add(hit.file);
				recalled.push(`${hit.file}:\n${content.trim()}`);
			} else {
				recalled.push(`${hit.file}: ${hit.text}`);
			}
		}
	}
	return recalled;
}

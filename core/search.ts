import config from "./config.ts";
import { memoryFiles, readMemory } from "./memory.ts";
import { embed, embedKept } from "./models.ts";

export { embed } from "./models.ts";

type Hit = {
	file: string;
	text: string;
	score: number;
};

// files included whole in the chat prompt
const promptFiles = ["core/index.md"];

// logs record what was said, right or wrong, so they are never recalled
const logFolder = "data/logs/";

// split a file into one chunk per content line, each labelled with its file and nearest heading, without the data folder every note is in,
// as its name would match any question about data
function chunk(file: string, content: string): string[] {
	const label = file.replace(/\.md$/, "").replace(/^data\//, "");
	const chunks: string[] = [];
	let heading = "";
	content.split("\n").forEach(raw => {
		const line = raw.trim();
		if (line.startsWith("#")) {
			heading = line.replace(/^#+\s*/, "");
		} else if (line) {
			chunks.push(`${label}${heading ? " > " + heading : ""}: ${line}`);
		}
	});
	return chunks;
}

// every labelled line of the memory files, with its file, leaving out the logs and the files in the chat prompt, which are never recalled
function lines(): Promise<{ file: string; text: string }[]> {
	const files = memoryFiles().filter(file => !file.startsWith(logFolder) && !promptFiles.includes(file));
	return Promise.all(files.map(file => readMemory(file).then(content => chunk(file, content).map(text => ({ file, text }))))).then(found => found.flat());
}

export function cosine(a: number[], b: number[]): number {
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

// which of some vectors is nearest a target, by its index
export function nearestOf(target: number[], vectors: number[][]): number {
	const scores = vectors.map(vector => cosine(target, vector));
	return scores.indexOf(Math.max(...scores));
}

// every memory line scored against the query, best first, with exact text matches ranked above the rest
async function rank(query: string): Promise<Hit[]> {
	const found = await lines();
	const [[target], vectors] = await Promise.all([embed([query]), embedKept(found.map(item => item.text))]);
	const needle = query.toLowerCase();
	return found
		.map((item, i) => ({
			file: item.file,
			text: item.text.slice(item.text.indexOf(": ") + 2),
			score: cosine(target, vectors[i]) + (item.text.toLowerCase().includes(needle) ? 1 : 0)
		}))
		.sort((a, b) => b.score - a.score);
}

// memory recalled automatically for a request: the closest lines, except that a short file is given whole, so the model sees all of a
// list rather than a few of its lines; the limit counts what is recalled, so several close lines from one short file do not crowd out
// the next file
export async function recall(query: string): Promise<string[]> {
	const hits = (await rank(query))
		.filter(hit => hit.score >= config.search.recallScore);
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

// the lines of memory nearest a query, near enough to answer it, closest first, up to the recall limit, as they were written
export function recallLines(query: string): Promise<string[]> {
	return rank(query).then(hits => hits.filter(hit => hit.score >= config.search.recallScore).slice(0, config.search.recall).map(hit => hit.text.replace(/^[-*]\s+/, "")));
}

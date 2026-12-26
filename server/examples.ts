import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import config from "./config.ts";
import { phraseCommands } from "./phrases.ts";
import { cosine, embed } from "./search.ts";
import { bare } from "./words.ts";

// the example phrasings of each command in commands.json, embedded, to recognise a command said in a way the phrase tree does not know:
// the command whose example is nearest what was said, if it is near enough

// the examples' vectors as stored: the model they were made with, and each example's vector by its words, so only new ones are embedded
type Index = { model: string; vectors: Record<string, number[]> };

const indexFile = path.resolve(import.meta.dirname, "..", config.commands.index);

// every example, as bare words like what is said, with its command
const examples = Object.entries(phraseCommands).flatMap(([name, command]) => (command.examples ?? []).map(text => ({ name, words: bare(text) })));

let ready: Promise<Index> | null = null;

// the vectors of every example, read from disk, embedding those not stored yet, made once, or again after a failure
export function embedExamples(): Promise<Index> {
	ready ??= readFile(indexFile, "utf8")
		.then(JSON.parse, () => null)
		.then((stored: Index | null) => {
			const index = stored?.model === config.commands.model ? stored : { model: config.commands.model, vectors: {} },
					missing = [...new Set(examples.map(example => example.words).filter(words => !index.vectors[words]))];
			return !missing.length ? index : embed(missing, config.commands.model)
				.then(vectors => {
					missing.forEach((words, i) => index.vectors[words] = vectors[i]);
					return mkdir(path.dirname(indexFile), { recursive: true });
				})
				.then(() => writeFile(indexFile, JSON.stringify(index)))
				.then(() => index);
		})
		.catch((error: Error) => {
			ready = null;
			throw error;
		});
	return ready;
}

// the command among some whose example is nearest some words, with how near, from 0 to 1, or null when none of them has examples
export function nearest(commands: string[], words: string): Promise<{ name: string; score: number } | null> {
	return Promise.all([embedExamples(), embed([words], config.commands.model)]).then(([index, [target]]) => examples
		.filter(example => commands.includes(example.name))
		.map(example => ({ name: example.name, score: cosine(target, index.vectors[example.words]) }))
		.reduce<{ name: string; score: number } | null>((best, example) => !best || example.score > best.score ? example : best, null));
}

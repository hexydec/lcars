import { embed, embedKept } from "./models.ts";
import { phraseCommands } from "./phrases.ts";
import { cosine } from "./search.ts";
import { bare } from "./words.ts";

// the example phrasings of each command in commands.json, embedded, to recognise a command said in a way the phrase tree does not know:
// the command whose example is nearest what was said, if it is near enough

// every example, as bare words like what is said, with its command
const examples = Object.entries(phraseCommands).flatMap(([name, command]) => (command.examples ?? []).map(text => ({ name, words: bare(text) })));

// the vectors of every example, embedding those not kept already
export function embedExamples(): Promise<number[][]> {
	return embedKept(examples.map(example => example.words));
}

// the command among some whose example is nearest some words, with how near, from 0 to 1, or null when none of them has examples
export function nearest(commands: string[], words: string): Promise<{ name: string; score: number } | null> {
	return Promise.all([embedExamples(), embed([words])]).then(([vectors, [target]]) => examples
		.map((example, i) => ({ name: example.name, score: cosine(target, vectors[i]) }))
		.filter(example => commands.includes(example.name))
		.reduce<{ name: string; score: number } | null>((best, example) => !best || example.score > best.score ? example : best, null));
}

import tree from "../commands.json" with { type: "json" };
import { isCrewName } from "./crew.ts";
import { findable, lookUp } from "./ship/navigation.ts";
import { numberWords } from "./words.ts";

// the phrase tree in commands.json, which decides from the words on the left which command something said is for: the keyword that
// matches furthest wins at each level, and once one has matched there is no going back, so what follows it either leads on, goes to
// the node for anything else, or is answered with the node's reply for words it does not know

// the modes the computer can be in, each with its own tree
export type Mode = "command" | "dictation" | "countdown" | "lost";

// a node of the tree: the keywords that lead to it, and the command they reach, or the commands to choose between by their conditions,
// or else the nodes that follow and what is said when none of them does
type Node = { keywords: string[]; command?: string | string[]; next?: Node[]; unknown?: string };

// where some words lead: to the commands to choose between, with the words each keyword along the way matched, what follows them,
// and the words each placeholder matched by its name, or to a reply for words the tree does not know, with the commands the branch
// it stopped in leads to
export type Reached = { choices: string[]; path: string[]; rest: string; named: Record<string, string>; within: string[] } | { reply: string; within: string[] };

// a keyword matched: how far into the words it reaches, the node it leads to, or null for fluff, and what its placeholders matched
type Match = { node: Node | null; end: number; named: Record<string, string> };

const fluff: { before: string[]; after: string[] } = tree.fluff;
const modes = tree.modes as Record<Mode, Node[]>;

// each command's group, the condition under which it is chosen from several, such as a hail waiting to be answered, what it needs
// from what was said, by name with what each is, and example phrasings, to recognise it said in ways the tree does not know
export const phraseCommands: Record<string, { group: string; when?: string; entities?: Record<string, string>; examples?: string[] }> = tree.commands;

// what each placeholder stands for: whether some words are a number, a crew member, a place or sensor contact, a wormhole or a system
const placeholders: Record<string, (text: string) => boolean> = {
	number: text => /^\d+(?:\.\d+)?$/.test(text) || text in numberWords,
	crew: isCrewName,
	place: findable,
	wormhole: text => Boolean(lookUp(text)?.wormhole),
	system: text => {
		const place = lookUp(text);
		return place !== null && !place.planet && !place.station && !place.wormhole;
	}
};

// how far a placeholder takes the words from a position, as many as still stand for it, or no further when none do
function longest(test: (text: string) => boolean, words: string[], from: number): number {
	return Array.from({ length: words.length - from }, (_, i) => words.length - i).find(end => test(words.slice(from, end).join(" "))) ?? from;
}

// how far a keyword matches the words from a position, word by word, with what its placeholders matched, or null when it does not
function matched(keyword: string, words: string[], from: number): { end: number; named: Record<string, string> } | null {
	return keyword.split(" ").reduce<{ end: number; named: Record<string, string> } | null>((so, part) => {
		const placeholder = /^\{(\w+)\}$/.exec(part),
				end = !so ? -1 : placeholder ? longest(placeholders[placeholder[1]], words, so.end) : words[so.end] === part ? so.end + 1 : -1;
		return so && end > so.end ? { end, named: placeholder ? { ...so.named, [placeholder[1]]: words.slice(so.end, end).join(" ") } : so.named } : null;
	}, { end: from, named: {} });
}

// the words without the fluff at their end, such as "now" or "thank you"
function trimmed(words: string[]): string[] {
	const start = words.findIndex((_, i) => fluff.after.some(phrase => matched(phrase, words, i)?.end === words.length));
	return start < 0 ? words : trimmed(words.slice(0, start));
}

// the keyword among some nodes and any fluff that matches furthest from a position, the first listed when two match as far, or null
// when none does; nothing following, but for fluff, matches the keyword ""
function furthest(nodes: Node[], phrases: string[], words: string[], from: number): Match | null {
	const empty = trimmed(words.slice(from)).length === 0;
	return [...nodes.flatMap(node => node.keywords.map(keyword => ({ node, keyword }))), ...phrases.map(keyword => ({ node: null, keyword }))]
		.map(({ node, keyword }): Match | null => {
			const match = keyword === "" ? (empty ? { end: words.length, named: {} } : null) : keyword === "*" ? null : matched(keyword, words, from);
			return match && { node, ...match };
		})
		.reduce<Match | null>((most, match) => match && (!most || match.end > most.end) ? match : most, null);
}

// follow a node on from where its keyword ended: to its command with what follows, or to the furthest of the nodes after it, or else
// to the one for anything else, or the reply for words it does not know; within is what the language model's words may be instead by
// their examples: the commands of the branch they were reached through, as "what is" asks rather than orders
function follow(node: Node, words: string[], end: number, path: string[], named: Record<string, string>, within: string[]): Reached {
	const next = node.next ? furthest(node.next, [], words, end) : null,
			anything = node.next?.find(child => child.keywords.includes("*")),
			rest = trimmed(words.slice(end)).join(" ");
	if (node.command) {
		return { choices: [node.command].flat(), path, rest, named, within };
	} else if (next) {
		return follow(next.node!, words, next.end, next.end > end ? [...path, words.slice(end, next.end).join(" ")] : path, { ...named, ...next.named }, under(node.next!));
	} else if (anything) {
		return follow(anything, words, end, path, named, under(node.next!));
	}
	return { reply: (node.unknown ?? "Unable to comply.").replace("{rest}", rest), within: under(node.next ?? []) };
}

// the commands some nodes lead to, by name, once each, without the language model or the look-up
function under(nodes: Node[]): string[] {
	const commands = (from: Node[]): string[] => from.flatMap(node => [...[node.command ?? []].flat(), ...commands(node.next ?? [])]);
	return [...new Set(commands(nodes))].filter(name => name !== "{model}" && name !== "{ask}").map(name => name.replace(/^\{(\w+)\}$/, "$1"));
}

// the commands a mode's tree reaches, by name, without the language model
export function reachable(mode: Mode): string[] {
	return under(modes[mode]);
}

// some words without the fluff at either end, such as "computer, could you" and "thank you"
export function stripped(words: string[]): string[] {
	const start = fluff.before.map(phrase => matched(phrase, words, 0)?.end ?? 0).reduce((most, end) => Math.max(most, end), 0);
	return start ? stripped(words.slice(start)) : trimmed(words);
}

// where some words lead in a mode's tree: fluff at the start is passed over, unless a keyword matches further, and words no keyword
// matches go to the node for anything else
export function reach(mode: Mode, words: string[]): Reached {
	const nodes = modes[mode],
			first = furthest(nodes, fluff.before, words, 0);
	if (first && !first.node) {
		return reach(mode, words.slice(first.end));
	} else if (first) {
		return follow(first.node!, words, first.end, [words.slice(0, first.end).join(" ")], first.named, under(nodes));
	}
	return follow(nodes.find(node => node.keywords.includes("*"))!, words, 0, [], {}, under(nodes));
}

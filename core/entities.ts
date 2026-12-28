import tree from "../commands.json" with { type: "json" };
import type { Act, Entities, Heard, Needs, Said } from "./command.ts";
import { isCrewName } from "./crew.ts";
import { broadcast } from "./events.ts";
import { stripped } from "./phrases.ts";
import { findable } from "./ship/navigation.ts";
import { respelling } from "./starmap.ts";

// finding the parts of what was said a command needs: from the words after its keywords where the phrase tree led to it, and from the
// whole sentence where those weren't enough or it was recognised by its examples, names found wherever they were said, and the rest read
// by the command as it reads the words after its keywords; a command that still hasn't what it needs hands over to another path, where
// commands.json names one, or says why it can't be done

// what each command needs, by name with the kind of each part, and the path it hands over to when it can't be found
const commands: Record<string, { group: string; entities?: Record<string, string>; otherwise?: string }> = tree.commands;

// the kinds of part found as names wherever they were said: a place or sensor contact, or a member of the crew; any other kind is read
// by the command itself
const names: Record<string, (text: string) => boolean> = {
	place: findable,
	crew: isCrewName
};

// the paths commands hand over to, by name, each given what was said and the parts found, and giving the reply, or null when it
// found nothing either
const handovers: Record<string, (said: Said, entities: Entities) => Promise<string | null>> = {};

// make a path commands can hand over to, by the name commands.json gives it
export function handOver(name: string, path: (said: Said, entities: Entities) => Promise<string | null>): void {
	handovers[name] = path;
}

// the longest run of words that is a name of a kind, the first of those as long, or "" when none is
function nameIn(words: string[], test: (text: string) => boolean): string {
	return words.flatMap((_, from) => words.slice(from).map((__, i) => words.slice(from, words.length - i).join(" ")))
		.filter(test)
		.reduce((longest, run) => !longest || run.split(" ").length > longest.split(" ").length ? run : longest, "");
}

// the parts a command needs, found in the whole of what was said, without the fluff at either end: names wherever they were said, unless
// the phrase tree read one already, kept as said so "transwarp conduit" isn't cut to "conduit", and the rest as the command reads them
// when the whole sentence follows its keywords
function extract(name: string, needs: Needs, heard: Heard, exact: Entities | null): Entities {
	const words = stripped(heard.said.words.split(" ").filter(Boolean)),
			read = needs.parse({ ...heard, path: [], rest: words.join(" "), named: {} });
	return { ...read, ...Object.fromEntries(Object.entries(commands[name]?.entities ?? {}).filter(([, kind]) => kind in names).map(([key, kind]) => [key, exact?.[key] || nameIn(words, names[kind])])) };
}

// the parts a command needs and whether they are enough: from the words after its keywords when the phrase tree led to it and they
// are, or else as found in the whole sentence; when neither is enough, the words after its keywords, if any, so the command can say what
// it couldn't do in the words that were said
function found(name: string, needs: Needs, heard: Heard): { entities: Entities; ready: boolean } {
	const exact = heard.exact ? needs.parse(heard) : null,
			given = exact && needs.ready(exact) ? null : extract(name, needs, heard, exact);
	return given === null ? { entities: exact!, ready: true } : needs.ready(given) ? { entities: given, ready: true } : { entities: exact ?? given, ready: false };
}

// tell the interface the places that were misheard among the parts a command acts on, by the names they are written as, so what was
// said can be shown spelt right
function respell(name: string, entities: Entities): void {
	Object.entries(commands[name]?.entities ?? {}).filter(([key, kind]) => kind === "place" && entities[key]).forEach(([key]) => {
		const written = respelling(entities[key]);
		if (written) {
			broadcast({ type: "respelled", heard: entities[key], name: written });
		}
	});
}

// a command that needs parts of what was said, carried out once they are found, or handed over to the path commands.json names when
// they can't be, such as looking a place up that isn't on the star chart, or else, or when that finds nothing, saying why it can't be
// done
export function needing(name: string, needs: Needs): (heard: Heard) => Act {
	return heard => reply => {
		const { entities, ready } = found(name, needs, heard),
				path = handovers[commands[name]?.otherwise ?? ""];
		return (!ready && path ? path(heard.said, entities) : Promise.resolve(null)).then(text => {
			if (text) {
				reply.push(text);
			} else {
				respell(name, entities);
				return needs.act(entities)(reply);
			}
		});
	};
}

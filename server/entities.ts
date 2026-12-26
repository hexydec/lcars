import tree from "../commands.json" with { type: "json" };
import type { Act, Entities, Heard, Needs, Said } from "./command.ts";
import config from "./config.ts";
import { bare, numberWords } from "./words.ts";

// finding the parts of what was said a command needs: from the words after its keywords where the phrase tree led to it, and from the
// whole sentence by a small language model where those weren't enough or it was recognised by its examples; a command that still
// hasn't what it needs hands over to another path, where commands.json names one, or says why it can't be done

// what each command needs, by name with what each part is, and the path it hands over to when it can't be found
const commands: Record<string, { group: string; entities?: Record<string, string>; otherwise?: string }> = tree.commands;

// the paths commands hand over to, by name, each given what was said and the parts found, and giving the reply, or null when it
// found nothing either
const handovers: Record<string, (said: Said, entities: Entities) => Promise<string | null>> = {};

// make a path commands can hand over to, by the name commands.json gives it
export function handOver(name: string, path: (said: Said, entities: Entities) => Promise<string | null>): void {
	handovers[name] = path;
}

// a language model's answer to something said, as JSON in the shape a schema gives, the model guided by a system prompt and any worked
// examples, each something said and the answer to it
export function structured<T>(model: string, system: string, text: string, schema: object, examples: [string, object][] = []): Promise<T> {
	return fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			temperature: 0,
			max_tokens: 300,
			model,
			messages: [{ role: "system", content: system }, ...examples.flatMap(([said, answer]) => [{ role: "user", content: said }, { role: "assistant", content: JSON.stringify(answer) }]), { role: "user", content: text }],
			response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
			stream: false
		})
	}).then(response => response.ok
		? response.json().then((answer: { choices: { message: { content: string } }[] }) => JSON.parse(answer.choices[0].message.content) as T)
		: response.text().then(error => Promise.reject(new Error(`LLM server returned ${response.status}: ${error}`))));
}

// a word as it is compared, number words as digits
function compared(word: string): string {
	return numberWords[word] ?? word;
}

// whether two words of four letters or more are one letter apart, as a model spells "vulcan" "vulkan"
function oneApart(a: string, b: string): boolean {
	const [short, long] = a.length <= b.length ? [a, b] : [b, a];
	let same = 0;
	while (same < short.length && short[same] === long[same]) {
		same++;
	}
	return short.length >= 4 && long.length - short.length <= 1 && short.slice(short.length === long.length ? same + 1 : same) === long.slice(same + 1);
}

// a part a model found in something said, in lower case without small words or punctuation, as the words of a command are, keeping
// the symbols of a sum, with a word it spelt a letter apart from one said as it was said; or "" when fewer than half its words were
// said, as when the model made it up
export function heardIn(text: string, value: string): string {
	const said = bare(text).split(" "),
			words = value.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}\s+\-*/^%.()]/gu, " ").replace(/\b(?:please|the|a|this|that)\b/g, " ").replace(/\s+/g, " ").trim(),
			heard = (token: string) => said.some(word => compared(word) === compared(token)) ? token : said.find(word => oneApart(word, token)),
			tokens = words.match(/[\p{L}\p{N}.]+/gu) ?? [];
	return tokens.length && tokens.filter(token => heard(token) !== undefined).length * 2 >= tokens.length ? words.replace(/[\p{L}\p{N}.]+/gu, token => heard(token) ?? token) : "";
}

// the parts a command needs, found in the whole of what was said by the small model, each as said, or "" when it wasn't
function extract(name: string, text: string): Promise<Entities> {
	const wanted = commands[name]?.entities ?? {},
			keys = Object.keys(wanted),
			system = `Extract the parts of a spoken order to a starship computer. Copy each part in the words it was said in, or give an empty string when it was not said.\n${keys.map(key => `- ${key}: ${wanted[key]}`).join("\n")}`,
			schema = { type: "object", properties: Object.fromEntries(keys.map(key => [key, { type: "string" }])), required: keys, additionalProperties: false };
	return !keys.length ? Promise.resolve({}) : structured<Record<string, unknown>>(config.llm.extractModel, system, text, schema)
		.then(found => Object.fromEntries(keys.map(key => [key, heardIn(text, typeof found[key] === "string" ? found[key] : "")])));
}

// the parts a command needs and whether they are enough: from the words after its keywords when the phrase tree led to it and they
// are, or else as the small model finds them in the whole sentence; when neither is enough, the words after its keywords, if any, so
// the command can say what it couldn't do in the words that were said
function found(name: string, needs: Needs, heard: Heard): Promise<{ entities: Entities; ready: boolean }> {
	const exact = heard.exact ? needs.parse(heard) : null;
	return exact && needs.ready(exact) ? Promise.resolve({ entities: exact, ready: true }) : extract(name, heard.said.text)
		.then(given => needs.ready(given) ? { entities: given, ready: true } : { entities: exact ?? given, ready: false })
		.catch((error: Error) => {
			console.error(`Extracting what ${name} needs failed: ${error.message}`);
			return { entities: exact ?? {}, ready: false };
		});
}

// a command that needs parts of what was said, carried out once they are found, or handed over to the path commands.json names when
// they can't be, such as looking a place up that isn't on the star chart, or else, or when that finds nothing, saying why it can't be
// done
export function needing(name: string, needs: Needs): (heard: Heard) => Act {
	return heard => reply => found(name, needs, heard).then(({ entities, ready }) => {
		const path = handovers[commands[name]?.otherwise ?? ""];
		return (!ready && path ? path(heard.said, entities) : Promise.resolve(null)).then(text => {
			if (text) {
				reply.push(text);
			} else {
				return needs.act(entities)(reply);
			}
		});
	});
}

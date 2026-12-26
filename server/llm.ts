import type { Event, Run, Said, Turn } from "./command.ts";
import config from "./config.ts";
import { heardIn, structured } from "./entities.ts";
import { findOut } from "./lookup.ts";
import { chatPrompt, context } from "./prompt.ts";
import { recall } from "./search.ts";
import { navigationState } from "./ship/navigation.ts";
import { damageReport } from "./ship/systems.ts";

// what no command takes: sorted by the small model into a question of fact, which is looked up, or anything else, which the language
// model talks through, as it does a question nothing could be found for

type Message = {
	role: "system" | "user" | "assistant";
	content: string;
};

// stream a chat completion from the OpenAI-compatible server, yielding each piece of text, cut off at a length so a small model that
// repeats itself stops
async function* complete(messages: Message[], model: string): AsyncGenerator<string> {
	const response = await fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			messages,
			max_tokens: config.llm.replyTokens,
			stream: true
		})
	});
	if (response.ok && response.body) {

		// server-sent events: one JSON chunk per "data:" line
		let buffer = "";
		for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
			buffer += chunk;
			const lines = buffer.split("\n");
			buffer = lines.pop()!;
			for (const line of lines) {
				if (line.startsWith("data: ") && line !== "data: [DONE]") {
					const text: string | null | undefined = JSON.parse(line.slice(6)).choices[0]?.delta?.content;
					if (text) {
						yield text;
					}
				}
			}
		}
	} else {
		throw new Error(`LLM server returned ${response.status}: ${await response.text()}`);
	}
}

// the system prompt the LLM server last read, and so holds in its cache
let cached = "";

// have one model read a system prompt into its cache, and so be loaded
function prime(model: string, system: string): Promise<void> {
	return fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			messages: [{ role: "system", content: system }, { role: "user", content: "Status." }],
			max_tokens: 1,
			stream: false
		})
	}).then(response => response.ok
		? response.text().then(() => undefined)
		: response.text().then(error => Promise.reject(new Error(`LLM server returned ${response.status}: ${error}`))));
}

// have the LLM server read the chat prompt ahead of the next request, when it has changed since it last read it, with the small model
// loaded alongside, returning whether it did
export function warm(): Promise<boolean> {
	return chatPrompt().then(system => {
		if (system !== cached) {
			cached = system;
			return Promise.all([prime(config.llm.model, system), prime(config.llm.extractModel, "Extract.")]).then(() => true);
		} else {
			return false;
		}
	});
}

// talk through what was said, given the time, the ship's state and what memory recalls for it, and the conversation so far
async function* chat(text: string, history: Turn[]): AsyncGenerator<Event> {
	cached = await chatPrompt();
	const recalled = await recall(text).catch((error: Error) => {
		console.error(`Recalling memory failed: ${error.message}`);
		return [];
	});
	for await (const piece of complete([
		{ role: "system", content: cached },
		...history,
		{ role: "system", content: context(recalled, `${navigationState()} ${damageReport()}`) },
		{ role: "user", content: text }
	], config.llm.model)) {
		yield { type: "text", text: piece };
	}
}

// whether something said asks for a fact, with what it asks about, or is anything else, as sorted by the small model; anything else
// when it can't be sorted
function triage(text: string): Promise<{ kind: "fact" | "chat"; subject: string }> {
	const system = "Sort what was said to a starship computer. fact: a question asking for information about a person, place, thing or event, such as who, what, where, when, why or how questions. chat: anything else, such as greetings, conversation, opinions, jokes, or asking for something to be written or made up. subject: for a fact, what it asks about, copied in the words it was said in.",
			schema = { type: "object", properties: { kind: { type: "string", enum: ["fact", "chat"] }, subject: { type: "string" } }, required: ["kind", "subject"], additionalProperties: false };
	return structured<{ kind: "fact" | "chat"; subject: string }>(config.llm.extractModel, system, text, schema)
		.then(sorted => ({ kind: sorted.kind === "fact" ? "fact" as const : "chat" as const, subject: heardIn(text, String(sorted.subject)) }))
		.catch((error: Error) => {
			console.error(`Sorting what was said failed: ${error.message}`);
			return { kind: "chat" as const, subject: "" };
		});
}

// answer what no command takes: a question of fact from the memory banks, Memory Alpha or Wikipedia, saying it isn't available when none
// of them answers it, as when it was misheard, rather than the model guessing; or else in conversation, as is a question whose subject
// couldn't be found to look up; a question the tree knows as one comes with what it asks about, and isn't sorted; any code given with
// it is left out
export function freeform(said: Said, subject: string = ""): Run {
	return async function* () {
		yield { type: "log", question: said.text };
		yield { type: "model" };
		const sorted = subject ? { kind: "fact" as const, subject } : await triage(said.text),
				searched = sorted.kind === "fact" && sorted.subject !== "",
				found = searched ? await findOut(said.text, sorted.subject) : null;
		console.log(`Free-form "${said.text}": ${sorted.kind}${sorted.subject ? `, ${sorted.subject}` : ""}, ${found ? "found" : searched ? "not found" : "talked through"}`);
		if (found) {
			yield { type: "text", text: found };
		} else if (searched) {
			yield { type: "text", text: "That information is not available." };
		} else {
			yield* chat(said.text, said.history);
		}
	};
}

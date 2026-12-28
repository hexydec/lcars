import tree from "../commands.json" with { type: "json" };
import type { Event, Run, Said, Turn } from "./command.ts";
import { channel } from "./channel.ts";
import config from "./config.ts";
import type { Progress } from "./downloads.ts";
import { subjectOf, findOut } from "./lookup.ts";
import { embed, embedKept, library, load, together, type Model } from "./models.ts";
import { chatPrompt, context } from "./prompt.ts";
import { nearestOf, recall } from "./search.ts";
import { navigationState } from "./ship/navigation.ts";
import { damageReport } from "./ship/systems.ts";
import { bare } from "./words.ts";

// what no command takes: sorted by its nearest example into a question of fact, which is looked up, or anything else, which the
// optional language model talks through when this browser runs it, or is refused when it doesn't

type Message = {
	role: "system" | "user" | "assistant";
	content: string;
};

// writing a reply to a conversation, a piece at a time
type Writer = (messages: Message[], piece: (text: string) => void) => Promise<void>;

// the language model once it is loaded: its writer, and freeing it from the graphics card
type Talker = { write: Writer; free: () => Promise<unknown> };

let languageModel: Model<Talker> = { state: "unloaded" };

// download the language model, or read it from the cache, and load it on the graphics card, reporting the download's progress
export function loadLanguageModel(progress: Progress = () => {}): Promise<void> {
	const report = together(progress);
	return load(languageModel, next => {
		languageModel = next;
	}, () => library().then(({ AutoModelForCausalLM, AutoTokenizer, TextStreamer }) => Promise.all([
		AutoTokenizer.from_pretrained(config.llm.model, { progress_callback: report }),
		AutoModelForCausalLM.from_pretrained(config.llm.model, { device: "webgpu", dtype: config.llm.dtype as "fp16", progress_callback: report })
	]).then(([tokenizer, model]): Talker => ({
		write: (messages, piece) => {
			const inputs = tokenizer.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true }) as Record<string, unknown>;
			return model.generate({
				...inputs,
				max_new_tokens: config.llm.replyTokens,
				do_sample: true,
				temperature: config.llm.temperature,
				streamer: new TextStreamer(tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: piece })
			}).then(() => undefined);
		},
		free: () => model.dispose()
	})))).then(() => undefined);
}

// free the language model from the graphics card once conversation is switched off, read again from the cache if switched back on
export function unloadLanguageModel(): Promise<void> {
	if (languageModel.state === "loaded") {
		const { free } = languageModel.model;
		languageModel = { state: "unloaded" };
		return free().then(() => undefined);
	}
	return Promise.resolve();
}

// whether the language model is loaded, loading or failed, for the diagnostic
export function languageModelState(): Model<Talker>["state"] {
	return languageModel.state;
}

// a reply to a conversation from the language model, a piece at a time as it writes them
async function* complete(write: Writer, messages: Message[]): AsyncGenerator<string> {
	const pieces = channel<string>(),
			writing = write(messages, pieces.push).finally(pieces.close);
	yield* pieces.items;
	await writing;
}

// talk through what was said, given the time, the ship's state and what memory recalls for it, and the conversation so far
async function* chat(write: Writer, text: string, history: Turn[]): AsyncGenerator<Event> {
	const recalled = await recall(text).catch((error: Error) => {
		console.error(`Recalling memory failed: ${error.message}`);
		return [];
	});
	for await (const piece of complete(write, [
		{ role: "system", content: await chatPrompt() },
		...history,
		{ role: "system", content: context(recalled, `${navigationState()} ${damageReport()}`) },
		{ role: "user", content: text }
	])) {
		yield { type: "text", text: piece };
	}
}

// examples of questions of fact and of anything else, as bare words like what is said
const sorting = Object.entries(tree.triage).flatMap(([kind, examples]) => examples.map(text => ({ kind, words: bare(text) })));

// whether something said asks for a fact, with what it asks about, or is anything else, by the example it is nearest; anything else
// when it can't be sorted
function triage(text: string): Promise<{ kind: "fact" | "chat"; subject: string }> {
	return Promise.all([embed([bare(text)]), embedKept(sorting.map(example => example.words))])
		.then(([[target], vectors]) => {
			const kind = sorting[nearestOf(target, vectors)].kind;
			return kind === "fact" ? { kind: "fact" as const, subject: subjectOf(text) } : { kind: "chat" as const, subject: "" };
		})
		.catch((error: Error) => {
			console.error(`Sorting what was said failed: ${error.message}`);
			return { kind: "chat" as const, subject: "" };
		});
}

// answer what no command takes: a question of fact from the memory banks, Memory Alpha or Wikipedia, saying it isn't available when none
// of them answers it, as when it was misheard; or else in conversation when the language model is loaded, as is a question whose subject
// couldn't be found to look up, or refused when it isn't; a question the tree knows as one comes with what it asks about, and isn't
// sorted; any code given with it is left out
export function freeform(said: Said, subject: string = ""): Run {
	return async function* () {
		yield { type: "log", question: said.text };
		yield { type: "model" };
		const sorted = subject ? { kind: "fact" as const, subject } : await triage(said.text),
				searched = sorted.kind === "fact" && sorted.subject !== "",
				found = searched ? await findOut(said.text, sorted.subject) : null;
		console.log(`Free-form "${said.text}": ${sorted.kind}${sorted.subject ? `, ${sorted.subject}` : ""}, ${found ? "found" : searched ? "not found" : languageModel.state === "loaded" ? "talked through" : "refused"}`);
		if (found) {
			yield { type: "text", text: found };
		} else if (searched) {
			yield { type: "text", text: "That information is not available." };
		} else if (languageModel.state === "loaded") {
			yield* chat(languageModel.model.write, said.text, said.history);
		} else {
			yield { type: "text", text: "Unable to comply." };
		}
	};
}

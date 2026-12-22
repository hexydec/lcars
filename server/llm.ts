import { check, locked } from "./auth.ts";
import config from "./config.ts";
import { isClassifiedPath } from "./memory.ts";
import { systemPrompt, withContext } from "./prompt.ts";
import { recall } from "./search.ts";
import { definitions, isDirect, runTool } from "./tools.ts";

export type Turn = {
	role: "user" | "assistant";
	content: string;
};

type ToolCall = {
	id: string;
	type: "function";
	function: {
		name: string;
		arguments: string;
	};
};

type Message = {
	role: "system" | "user" | "assistant" | "tool";
	content: string;
	tool_calls?: ToolCall[];
	tool_call_id?: string;
};

type Delta = {
	content?: string | null;
	tool_calls?: {
		index: number;
		id?: string;
		function?: {
			name?: string;
			arguments?: string;
		};
	}[];
};

export type Event =
	| { type: "action"; text: string; direct: boolean }
	| { type: "text"; text: string }
	| { type: "secret" }
	| { type: "model" }
	| { type: "log"; question: string };

// stream a chat completion from the OpenAI-compatible server, yielding each delta
async function* complete(messages: Message[], model: string, tools: boolean): AsyncGenerator<Delta> {
	const response = await fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			messages,
			tools: tools ? definitions : undefined,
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
					const delta: Delta | undefined = JSON.parse(line.slice(6)).choices[0]?.delta;
					if (delta) {
						yield delta;
					}
				}
			}
		}
	} else {
		throw new Error(`LLM server returned ${response.status}: ${await response.text()}`);
	}
}

// parse the arguments the model wrote for a tool call
function parseArguments(json: string): Record<string, unknown> | null {
	try {
		return JSON.parse(json || "{}");
	} catch {
		return null;
	}
}

// the system prompt the LLM server last read, and so holds in its cache
let cached = "";

// have one model read the system prompt into its cache
async function prime(model: string, system: string, tools: boolean): Promise<void> {
	const response = await fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			messages: [{ role: "system", content: system }, { role: "user", content: "Status." }],
			tools: tools ? definitions : undefined,
			max_tokens: 1,
			stream: false
		})
	});
	if (response.ok) {
		await response.text();
	} else {
		throw new Error(`LLM server returned ${response.status}: ${await response.text()}`);
	}
}

// have the LLM server read the system prompt ahead of the next request, when it has changed since it last read it, returning whether it did
export async function warm(): Promise<boolean> {
	const system = await systemPrompt();
	if (system !== cached) {
		cached = system;
		await prime(config.llm.model, system, true);
		if (config.llm.answerModel) {
			await prime(config.llm.answerModel, system, false);
		}
		return true;
	}
	return false;
}

// a request waiting for the user's authorisation code, carried on by resume once the code is accepted
type Held = {
	question: string;
	at: number;
	resume: () => AsyncGenerator<Event>;
};

const holdFor = 60000;
let held: Held | null = null;

// hold a request until the user gives their authorisation code
export function* withhold(question: string, resume: () => AsyncGenerator<Event>): Generator<Event> {
	held = { question, at: Date.now(), resume };
	yield { type: "secret" };
	yield { type: "text", text: "Authorisation required." };
}

// carry on with held tool calls, then with the model if they need it, with the request authorised throughout
async function* resumeCalls(messages: Message[], calls: ToolCall[], round: number, question: string): AsyncGenerator<Event> {
	if (yield* runCalls(messages, calls, round, question, true)) {
		yield* converse(messages, round + 1, question, true);
	}
}

// tool calls that need authorisation: the tools listed in the config, and any that touch classified files
function restricted(name: string, args: Record<string, unknown>): boolean {
	return config.auth.tools.includes(name) || (typeof args.path === "string" && isClassifiedPath(args.path));
}

// run the model's tool calls in turn, returning whether the model should go on: not when one has been held for authorisation,
// nor when every call was to a tool whose result is the reply, which is then spoken as it is
async function* runCalls(messages: Message[], calls: ToolCall[], round: number, question: string, granted: boolean): AsyncGenerator<Event, boolean> {
	const direct = calls.every(call => isDirect(call.function.name));
	const results: string[] = [];
	for (const [i, call] of calls.entries()) {
		const args = parseArguments(call.function.arguments);
		const needsCode = args !== null && restricted(call.function.name, args) && !granted;
		if (needsCode && !locked()) {
			yield* withhold(question, () => resumeCalls(messages, calls.slice(i), round, question));
			return false;
		}
		yield { type: "action", text: `${call.function.name} ${args?.path ?? args?.query ?? ""}`.trim(), direct };
		const result = !args
			? "Error: the arguments were not valid JSON"
			: needsCode
				? "Access denied: restricted functions are locked after failed authorisation attempts. Tell the user to try again later."
				: await runTool(call.function.name, args);
		messages.push({ role: "tool", tool_call_id: call.id, content: result });
		results.push(result);
	}
	if (direct && !results.some(result => result.startsWith("Error:"))) {
		yield { type: "text", text: results.join(" ") };
		return false;
	}
	return true;
}

// stream replies and run tool calls until the model stops calling them;
// with an answer model set, the main model makes one round of tool calls and the answer model writes the reply from their results
async function* converse(messages: Message[], first: number, question: string, granted: boolean): AsyncGenerator<Event> {
	for (let round = first; round < config.llm.maxRounds; round++) {

		// stream the reply, collecting any tool calls
		const answering = config.llm.answerModel !== "" && round > 0;
		let content = "";
		const calls: ToolCall[] = [];
		for await (const delta of complete(messages, answering ? config.llm.answerModel : config.llm.model, !answering)) {
			if (delta.content) {
				content += delta.content;
				yield { type: "text", text: delta.content };
			}
			for (const part of delta.tool_calls ?? []) {
				calls[part.index] ??= { id: part.id ?? `call_${round}_${part.index}`, type: "function", function: { name: "", arguments: "" } };
				calls[part.index].function.name += part.function?.name ?? "";
				calls[part.index].function.arguments += part.function?.arguments ?? "";
			}
		}
		messages.push({ role: "assistant", content, tool_calls: calls.length ? calls : undefined });

		// run the tools and go round again, or finish
		if (!calls.length || !(yield* runCalls(messages, calls, round, question, granted))) {
			return;
		}
	}
	yield { type: "text", text: " Unable to comply. The request exceeded the processing limit." };
}

// answer a question
export async function* answer(history: Turn[], question: string): AsyncGenerator<Event> {
	cached = await systemPrompt();
	held = null;
	yield { type: "log", question };
	yield { type: "model" };
	yield* converse([
		{ role: "system", content: cached },
		...history,
		{ role: "user", content: withContext(question, await recall(question)) }
	], 0, question, false);
}

// drop a request waiting for authorisation, when the user cancels
export function release(): void {
	held = null;
}

// whether the next thing the user says is an authorisation code
export function awaitingCode(): boolean {
	return held !== null && Date.now() - held.at < holdFor;
}

// check the user's authorisation code, and on success carry on with the request waiting for it; each code authorises that one request only
export async function* authorise(code: string): AsyncGenerator<Event> {
	const pending = awaitingCode() ? held : null;
	if (pending) {
		const outcome = /^\W*(cancel|abort|belay|never ?mind)\b/i.test(code) ? "cancelled" : check(code);
		if (outcome === "granted") {
			held = null;
			yield { type: "log", question: pending.question };
			yield { type: "text", text: "Authorisation accepted. " };
			yield* pending.resume();
		} else if (outcome === "rejected") {
			pending.at = Date.now();
			yield { type: "secret" };
			yield { type: "text", text: "Authorisation code rejected." };
		} else if (outcome === "locked") {
			held = null;
			yield { type: "text", text: "Authorisation failed. Restricted access is locked." };
		} else {
			held = null;
			yield { type: "text", text: "Authorisation cancelled." };
		}
	} else {
		yield { type: "text", text: "No request is awaiting authorisation." };
	}
}

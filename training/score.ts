import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import config from "../server/config.ts";
import type { Expectation, Expected } from "./eval-cases.ts";

// score Ollama models on the held-out test cases, sent the way the computer sends them, so a model is scored as it is served:
// node training/score.ts granite4:micro computer

type Message = {
	role: "system" | "user" | "assistant" | "tool";
	content: string;
	name?: string;
	tool_calls?: { type: "function"; function: { name: string; arguments: Record<string, unknown> } }[];
};

type Case = { id: string; group: string; tools: unknown[]; messages: Message[]; expect: Expectation };

type Call = { name: string; args: Record<string, unknown>; invalid?: string };

type Result = { id: string; group: string; passed: boolean; reason: string; calls: Call[]; words: string; seconds: number };

type Summary = { name: string; passed: number; total: number; groups: Record<string, string>; junk_accepted: number; wrongly_refused: number; seconds: number };

const folder = path.join(import.meta.dirname, "data");
const cases: Case[] = readFileSync(path.join(folder, "eval.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const restate = "Unable to comply. Please restate";

// the conversation as the computer sends it: tool call arguments as JSON text, and each result tied to its call
function outgoing(messages: Message[]): object[] {
	let made = 0;
	let answered = 0;
	return messages.map(message => message.tool_calls
		? { ...message, tool_calls: message.tool_calls.map(call => ({ id: `call_${made++}`, type: "function", function: { name: call.function.name, arguments: JSON.stringify(call.function.arguments) } })) }
		: message.role === "tool" ? { role: "tool", tool_call_id: `call_${answered++}`, content: message.content } : message);
}

// the arguments the model wrote for a tool call
function parseArguments(json: string): Pick<Call, "args" | "invalid"> {
	try {
		return { args: JSON.parse(json || "{}") };
	} catch {
		return { args: {}, invalid: json };
	}
}

// ask the model to take the computer's next turn
async function ask(model: string, test: Case): Promise<{ calls: Call[]; words: string; seconds: number }> {
	const start = Date.now();
	const response = await fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			temperature: 0,
			max_tokens: 300,
			messages: outgoing(test.messages),
			tools: test.tools,
			stream: false
		})
	});
	if (response.ok) {
		const message: { content: string | null; tool_calls?: { function: { name: string; arguments: string } }[] } = (await response.json()).choices[0].message;
		return {
			calls: (message.tool_calls ?? []).map(call => ({ name: call.function.name, ...parseArguments(call.function.arguments) })),
			words: (message.content ?? "").trim(),
			seconds: (Date.now() - start) / 1000
		};
	}
	throw new Error(`${model}: ${response.status} ${await response.text()}`);
}

// whether a call is to the expected tool, with each expected argument a string matching its pattern; a missing argument is empty
function matches(expected: Expected, call: Call): boolean {
	return call.name === expected.name && Object.entries(expected.args ?? {}).every(([key, pattern]) => {
		const value = call.args[key] ?? "";
		return typeof value === "string" && new RegExp(pattern, "i").test(value);
	});
}

// whether the answer is right, and why not
function judge(expect: Expectation, calls: Call[], words: string): [boolean, string] {
	if ("calls" in expect) {
		const missing = expect.calls.find(options => !options.some(option => calls.some(call => matches(option, call))));
		return calls.length === 0
			? [false, `no tool call, said: ${words.slice(0, 160)}`]
			: [!missing, missing ? `wanted ${JSON.stringify(missing.map(option => option.name))}, got ${JSON.stringify(calls)}` : ""];
	} else if (calls.length) {
		return [false, `called ${JSON.stringify(calls.map(call => call.name))} instead of replying`];
	} else {
		const { pattern, includes = [], excludes = [] } = expect.reply;
		const problems = [
			...pattern && !new RegExp(pattern, "i").test(words) ? [`does not match ${pattern}`] : [],
			...includes.filter(part => !new RegExp(part, "i").test(words)).map(part => `lacks ${part}`),
			...excludes.filter(part => new RegExp(part, "i").test(words)).map(part => `has ${part}`)
		];
		return [!problems.length, problems.length ? `${problems.join("; ")}: ${words.slice(0, 160)}` : ""];
	}
}

// score one model on every case, after one untimed request to load it and read the system prompt into its cache
async function score(model: string): Promise<Summary> {
	await ask(model, cases[0]);
	console.log(`\n## ${model}`);
	const results: Result[] = [];
	for (const test of cases) {
		const { calls, words, seconds } = await ask(model, test);
		const [passed, reason] = judge(test.expect, calls, words);
		results.push({ id: test.id, group: test.group, passed, reason, calls, words, seconds });
		console.log(`${passed ? "pass" : "FAIL"}  ${test.id.padEnd(18)} ${seconds.toFixed(1).padStart(5)}s  ${reason}`);
	}

	// the scores by group, how often junk got through and real requests were refused as junk, and the time for each answer
	const groups = [...new Set(results.map(result => result.group))].sort().map(group => results.filter(result => result.group === group));
	const summary: Summary = {
		name: model,
		passed: results.filter(result => result.passed).length,
		total: results.length,
		groups: Object.fromEntries(groups.map(list => [list[0].group, `${list.filter(result => result.passed).length}/${list.length}`])),
		junk_accepted: results.filter(result => result.group === "junk" && !result.passed).length,
		wrongly_refused: results.filter(result => result.group !== "junk" && result.words.includes(restate)).length,
		seconds: Math.round(results.reduce((total, result) => total + result.seconds, 0) / results.length * 100) / 100
	};
	writeFileSync(path.join(folder, `scores-${model.replace(/[^\w.-]+/g, "-")}.json`), JSON.stringify({ summary, results }, null, 1));
	console.log(JSON.stringify(summary, null, 1));
	return summary;
}

const models = process.argv.slice(2);
if (models.length) {
	const summaries: Summary[] = [];
	for (const model of models) {
		summaries.push(await score(model));
	}

	// every model side by side, by group
	const column = (value: string | number) => String(value).slice(0, 16).padStart(18);
	const row = (label: string, values: (string | number)[]) => console.log(label.padEnd(16) + values.map(column).join(""));
	console.log();
	row("", summaries.map(summary => summary.name));
	for (const group of [...new Set(summaries.flatMap(summary => Object.keys(summary.groups)))].sort()) {
		row(group, summaries.map(summary => summary.groups[group] ?? "-"));
	}
	row("total", summaries.map(summary => `${summary.passed}/${summary.total}`));
	row("junk accepted", summaries.map(summary => summary.junk_accepted));
	row("wrongly refused", summaries.map(summary => summary.wrongly_refused));
	row("seconds each", summaries.map(summary => summary.seconds));
} else {
	console.error("Usage: node training/score.ts <ollama model> [<ollama model> ...]   e.g. node training/score.ts granite4:micro computer");
	process.exitCode = 1;
}

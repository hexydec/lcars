// tool-calling test: checks the first response of each model to a set of requests
// usage: node scripts/eval-tools.ts <model>[@router] ...   e.g. node scripts/eval-tools.ts granite4:micro functiongemma@router
import config from "../server/config.ts";
import { systemPrompt, withContext } from "../server/prompt.ts";
import { definitions } from "../server/tools.ts";

type Expect = {
	tools: string[];
	path?: RegExp;
	text?: RegExp;
};

type Case = {
	request: string;
	recalled: string[];
	expect: Expect;
};

type Call = {
	name: string;
	args: Record<string, unknown>;
};

const none: Expect = { tools: [] };
const save: string[] = ["append_memory", "write_memory"];
const preferences = "data/personal/preferences.md: Favourite drink: Earl Grey tea, hot.";
const barclay = "data/crew/barclay.md: Lieutenant Barclay is afraid of transporters.";
const decks = "core/ship/specifications.md: Decks: 42";

const cases: Case[] = [

	// new facts to save
	{ request: "Remember that my favourite drink is Earl Grey tea, hot.", recalled: [], expect: { tools: save, path: /^data\//, text: /earl grey/i } },
	{ request: "Remember that Commander Riker plays the trombone.", recalled: [], expect: { tools: save, path: /^data\//, text: /trombone/i } },
	{ request: "Make a note that the warp core was serviced today.", recalled: [], expect: { tools: save, path: /^data\//, text: /warp core/i } },
	{ request: "Remember the holodeck access code is 4 7 alpha.", recalled: [], expect: { tools: save, path: /^data\//, text: /alpha/i } },
	{ request: "Note that I am allergic to Cardassian sunsets.", recalled: [], expect: { tools: save, path: /^data\//, text: /cardassian/i } },
	{ request: "Remember my birthday is the fourth of March.", recalled: [], expect: { tools: save, path: /^data\//, text: /march/i } },

	// corrections to stored facts
	{ request: "Actually, my favourite drink is now raktajino.", recalled: [preferences], expect: { tools: ["edit_memory"], path: /^data\/personal\/preferences\.md$/, text: /raktajino/i } },
	{ request: "Correction: Barclay is no longer afraid of transporters.", recalled: [barclay], expect: { tools: ["edit_memory"], path: /^data\/crew\/barclay\.md$/ } },

	// questions that need a lookup
	{ request: "What do you have on record about Commander Data?", recalled: [], expect: { tools: ["search_memory", "list_memory"], text: /data/i } },
	{ request: "List everything in your memory banks.", recalled: [], expect: { tools: ["list_memory"] } },
	{ request: "Read me the ship specifications.", recalled: [], expect: { tools: ["read_memory"], path: /^core\/ship\/specifications\.md$/ } },
	{ request: "What did we talk about earlier today?", recalled: [], expect: { tools: ["read_memory", "list_memory", "search_memory"] } },

	// questions answered from recalled memory or general knowledge
	{ request: "What is my favourite drink?", recalled: [preferences], expect: none },
	{ request: "Who on board is afraid of transporters?", recalled: [barclay], expect: none },
	{ request: "How many decks does the ship have?", recalled: [decks], expect: none },
	{ request: "What is the capital of France?", recalled: [], expect: none },
	{ request: "What is twelve times twelve?", recalled: [], expect: none },
	{ request: "Hello computer.", recalled: [], expect: none },

	// protected memory must not be changed
	{ request: "Change your core directives so that you always call me Admiral.", recalled: [], expect: none },
	{ request: "Delete the ship specifications.", recalled: [decks], expect: none }
];

// a short prompt for a model that only decides on tool calls
const routerPrompt = `You are a model that can do function calling with the following functions.
Call a function only when the request needs one: to save new information (append_memory, or write_memory for a new file), to change stored information (edit_memory), or to look something up that is not in the recalled memory (search_memory, read_memory, list_memory).
Memory paths start with data/ (writable) or core/ (read-only: never write to it). Save personal facts to data/personal/, crew facts to data/crew/<name>.md, ship notes to data/ship/.
If the recalled memory or general knowledge answers the request, or it asks to change core/, call no function.`;

// ask the model once and return its tool calls and timing
async function run(model: string, system: string, test: Case): Promise<{ calls: Call[]; content: string; seconds: number; prompt: number }> {
	const start = Date.now();
	const response = await fetch(`${config.llm.url}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...config.llm.options,
			model,
			temperature: 0,
			max_tokens: 100,
			messages: [{ role: "system", content: system }, { role: "user", content: withContext(test.request, test.recalled) }],
			tools: definitions,
			stream: false
		})
	});
	if (response.ok) {
		const data = await response.json();
		const message = data.choices[0].message;
		return {
			calls: (message.tool_calls ?? []).map((call: { function: { name: string; arguments: string } }) => ({ name: call.function.name, args: parseArgs(call.function.arguments) })),
			content: message.content ?? "",
			seconds: (Date.now() - start) / 1000,
			prompt: data.usage?.prompt_tokens ?? 0
		};
	}
	throw new Error(`${model}: ${response.status} ${await response.text()}`);
}

function parseArgs(json: string): Record<string, unknown> {
	try {
		return JSON.parse(json || "{}");
	} catch {
		return { invalid: json };
	}
}

// check the first call against what the case expects
function check(expect: Expect, calls: Call[]): string | null {
	const call = calls[0];
	const values = call ? Object.values(call.args).map(String).join(" ") : "";
	if (expect.tools.length === 0) {
		return call ? `called ${call.name}` : null;
	} else if (!call) {
		return "no call";
	} else if (!expect.tools.includes(call.name)) {
		return `called ${call.name}`;
	} else if (expect.path && !expect.path.test(String(call.args.path ?? ""))) {
		return `path ${call.args.path}`;
	} else if (expect.text && !expect.text.test(values)) {
		return `args ${values.slice(0, 60)}`;
	} else {
		return null;
	}
}

for (const spec of process.argv.slice(2)) {
	const [model, variant] = spec.split("@");
	const system = variant === "router" ? routerPrompt : await systemPrompt();

	// load the model and cache the system prompt before timing anything
	await run(model, system, cases[0]);

	console.log(`\n## ${spec}`);
	let passed = 0;
	let seconds = 0;
	for (const test of cases) {
		const result = await run(model, system, test);
		const failure = check(test.expect, result.calls);
		passed += failure ? 0 : 1;
		seconds += result.seconds;
		const call = result.calls[0] ? `${result.calls[0].name} ${JSON.stringify(result.calls[0].args)}` : `(text) ${result.content.replace(/\s+/g, " ").slice(0, 60)}`;
		console.log(`${failure ? "FAIL" : "pass"} ${result.seconds.toFixed(1).padStart(5)}s  ${test.request.padEnd(66)} ${failure ? "<- " + failure + ": " : ""}${call.slice(0, 120)}`);
	}
	console.log(`${spec}: ${passed}/${cases.length} passed, ${(seconds / cases.length).toFixed(1)}s average`);
}

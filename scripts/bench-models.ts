// speed test: how fast each Ollama model reads our full prompt and writes an answer from a pre-prepared tool result
// usage: node scripts/bench-models.ts [model ...]   (all chat models when none are given)
import config from "../server/config.ts";
import { readMemory } from "../server/memory.ts";
import { systemPrompt, withContext } from "../server/prompt.ts";
import { definitions } from "../server/tools.ts";

type Timings = {
	prompt_eval_count: number;
	prompt_eval_duration: number;
	eval_count: number;
	eval_duration: number;
	load_duration: number;
	message: { content: string };
};

const ollama = config.search.url;
const request = "Read me the ship specifications and tell me how long the ship is.";
const file = "core/ship/specifications.md";

async function post(path: string, body: unknown): Promise<any> {
	const response = await fetch(ollama + path, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body)
	});
	if (response.ok) {
		return response.json();
	}
	throw new Error(`${response.status} ${await response.text()}`);
}

async function capabilities(model: string): Promise<string[]> {
	return (await post("/api/show", { model })).capabilities ?? [];
}

// installed models that can call tools, as the computer needs them
async function toolModels(): Promise<string[]> {
	const { models } = await fetch(ollama + "/api/tags").then(response => response.json()) as { models: { name: string }[] };
	const names: string[] = [];
	for (const { name } of models) {
		if ((await capabilities(name)).includes("tools")) {
			names.push(name);
		}
	}
	return names;
}

// the conversation up to the point where the model answers from the file it read
async function conversation(): Promise<unknown[]> {
	return [
		{ role: "system", content: await systemPrompt() },
		{ role: "user", content: withContext(request, []) },
		{ role: "assistant", content: "", tool_calls: [{ function: { name: "read_memory", arguments: { path: file } } }] },
		{ role: "tool", tool_name: "read_memory", content: await readMemory(file) }
	];
}

const models = process.argv.length > 2 ? process.argv.slice(2) : await toolModels();
console.log("model                          prompt tok  read tok/s   gen tok  write tok/s   load   reply");
for (const model of models) {
	const think = (await capabilities(model)).includes("thinking") ? { think: false } : {};

	// unload the model, dropping any cached prompt, then load it with a tiny request so the timed run reads the whole prompt afresh
	await post("/api/generate", { model, keep_alive: 0 });
	await post("/api/chat", { model, ...think, messages: [{ role: "user", content: "Hi" }], stream: false, options: { num_predict: 1 } });
	const result: Timings = await post("/api/chat", {
		model,
		...think,
		messages: await conversation(),
		tools: definitions,
		stream: false,
		options: { temperature: 0, num_predict: 128 }
	});

	// free the memory before the next model
	await post("/api/generate", { model, keep_alive: 0 });

	const read = result.prompt_eval_count / result.prompt_eval_duration * 1e9;
	const write = result.eval_count / result.eval_duration * 1e9;
	console.log([
		model.padEnd(30),
		String(result.prompt_eval_count).padStart(10),
		read.toFixed(1).padStart(11),
		String(result.eval_count).padStart(9),
		write.toFixed(1).padStart(12),
		(result.load_duration / 1e9).toFixed(1).padStart(6) + "s",
		"  " + result.message.content.replace(/\s+/g, " ").slice(0, 70)
	].join(""));
}

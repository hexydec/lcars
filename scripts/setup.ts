// set up the project in one go: packages, private settings, memory, downloads, the embedding models and the build
// usage: npm run setup   (steps already done are skipped, so it can be run again after an update)
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp } from "node:fs/promises";
import path from "node:path";

const project = path.resolve(import.meta.dirname, "..");

// run a command in the project folder through the shell, so npm.cmd is found on Windows
function run(command: string): void {
	console.log(`> ${command}`);
	const result = spawnSync(command, { cwd: project, shell: true, stdio: "inherit" });
	if (result.status !== 0) {
		throw new Error(`${command} failed`);
	}
}

// copy a sample file or folder into place, unless it is already there
async function fromSample(sample: string, target: string): Promise<void> {
	if (existsSync(path.join(project, target))) {
		console.log(`${target}: present`);
	} else {
		await cp(path.join(project, sample), path.join(project, target), { recursive: true });
		console.log(`${target}: copied from ${sample}`);
	}
}

// pull an embedding model, if Ollama is installed
function pullEmbedding(model: string): void {
	console.log(`> ollama pull ${model}`);
	const result = spawnSync("ollama", ["pull", model], { stdio: "inherit" });
	if (result.error) {
		console.log(`Ollama was not found. Install it from https://ollama.com, then run: ollama pull ${model}`);
	} else if (result.status !== 0) {
		throw new Error(`ollama pull ${model} failed`);
	}
}

run("npm install");
await fromSample("config.local.sample.json", "config.local.json");
await fromSample("memory-sample", "memory");

// loaded after config.local.json is in place, so its settings are used
await import("./fetch.ts");
const { default: config } = await import("../server/config.ts");
pullEmbedding(config.search.model);
pullEmbedding(config.commands.model);

run("npm run build");
console.log("Setup complete. Edit config.local.json and memory/core/, then run: npm run dev");

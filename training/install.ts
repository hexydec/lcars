import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

// install a fine-tuned GGUF file in Ollama, with the chat template and settings of the Ollama model it was trained from,
// so prompts are rendered the way the model learnt them: node training/install.ts --gguf <file> --base granite4:1b --name computer

const { values } = parseArgs({
	options: {
		gguf: { type: "string" },
		base: { type: "string" },
		name: { type: "string", default: "computer" }
	}
});

if (values.gguf && values.base) {
	const gguf = path.resolve(values.gguf);
	const modelfile = execFileSync("ollama", ["show", "--modelfile", values.base], { encoding: "utf8" }).replace(/^FROM .*$/m, `FROM ${gguf}`);
	const file = path.join(path.dirname(gguf), `${values.name}.Modelfile`);
	writeFileSync(file, modelfile);
	execFileSync("ollama", ["create", values.name, "-f", file], { stdio: "inherit" });
	console.log(`Installed ${values.name}. To use it, set "llm": { "model": "${values.name}" } in config.local.json.`);
} else {
	console.error("Usage: node training/install.ts --gguf <file.gguf> --base <ollama model it was trained from, e.g. granite4:1b> [--name computer]");
	process.exitCode = 1;
}

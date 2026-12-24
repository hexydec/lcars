import { statfs } from "node:fs/promises";
import os from "node:os";
import { command } from "./command.ts";
import config from "./config.ts";
import { state } from "./state.ts";
import { root, tree, type MemoryNode } from "./memory.ts";
import { piperRunning } from "./speech.ts";
import { activeTimers } from "./timers.ts";

type Loaded = {
	models: { name: string; size: number; size_vram: number; expires_at: string }[];
};

const gigabyte = 1024 ** 3;

// processor use across all cores over a short sample
async function cpuLoad(): Promise<number> {
	const sample = () => os.cpus().reduce((total, cpu) => {
		const times = Object.values(cpu.times);
		return { idle: total.idle + cpu.times.idle, all: total.all + times.reduce((sum, time) => sum + time, 0) };
	}, { idle: 0, all: 0 });
	const start = sample();
	await new Promise(resolve => setTimeout(resolve, 500));
	const end = sample();
	return Math.round(100 * (1 - (end.idle - start.idle) / (end.all - start.all)));
}

function hours(seconds: number): string {
	const total = Math.floor(seconds / 60);
	return `${Math.floor(total / 60)} hours ${total % 60} minutes`;
}

function count(nodes: MemoryNode[]): number {
	return nodes.reduce((total, node) => total + (node.children ? count(node.children) : 1), 0);
}

// the models the LLM server holds in memory
async function models(): Promise<string> {
	try {
		const response = await fetch(`${config.search.url}/api/ps`, { signal: AbortSignal.timeout(3000) });
		const { models }: Loaded = await response.json();
		return models.length
			? "Language models loaded: " + models.map(model => `${model.name} using ${(model.size / gigabyte).toFixed(1)} gigabytes`).join(", ") + "."
			: "No language models are loaded.";
	} catch {
		return "The language model server is offline.";
	}
}

// the status_report tool: a diagnostic of the computer's own systems
export async function statusReport(): Promise<string> {
	const [load, disk, llm, files] = await Promise.all([cpuLoad(), statfs(root), models(), tree().then(count)]);
	const free = os.freemem() / gigabyte;
	const total = os.totalmem() / gigabyte;
	return [
		`Condition ${state.condition === "normal" ? "green" : state.condition}.`,
		`Processor load ${load} percent across ${os.cpus().length} cores.`,
		`Memory ${(total - free).toFixed(1)} of ${total.toFixed(1)} gigabytes in use.`,
		`Storage ${(disk.bavail * disk.bsize / gigabyte).toFixed(0)} gigabytes free of ${(disk.blocks * disk.bsize / gigabyte).toFixed(0)}.`,
		`System running for ${hours(os.uptime())}, computer core for ${hours(process.uptime())}.`,
		llm,
		`Voice synthesiser ${piperRunning() ? "online" : "on standby"}.`,
		`${files} files in the memory banks, ${activeTimers()} timers and reminders set.`
	].join("\n");
}

// a diagnostic of the computer itself: "run a diagnostic", "level one diagnostic", "computer diagnostic" or "computer status"; the ship's
// own status report is a ship command
export const status = command("status_report", said => {
	if (/^(?:run )?(?:level \w+ |full |computer |system |systems |self )?diagnostics?(?: report| on yourself)?$|^(?:computer|core|computer core) status(?: report)?$/.test(said.words)) {
		return async reply => {
			reply.push(await statusReport());
		};
	}
	return null;
});

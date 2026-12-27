import { replies } from "./command.ts";
import { languageModelLoaded } from "./llm.ts";
import { memoryFiles } from "./memory.ts";
import { state } from "./state.ts";
import { hasVoice, voices } from "./speech.ts";
import { activeTimers } from "./timers.ts";

const gigabyte = 1024 ** 3;

function hours(seconds: number): string {
	const total = Math.floor(seconds / 60);
	return `${Math.floor(total / 60)} hours ${total % 60} minutes`;
}

// a diagnostic of the computer's own systems, as far as the browser tells them: its processors and memory, the storage it uses, how long
// it has run, its models and voices, and what it holds
function statusReport(): Promise<string> {
	const device = navigator as Navigator & { deviceMemory?: number },
			loaded = Object.keys(voices).filter(hasVoice).length;
	return navigator.storage.estimate().then(({ usage = 0, quota = 0 }) => [
		`Condition ${state.condition === "normal" ? "green" : state.condition}.`,
		`${navigator.hardwareConcurrency} processor cores${device.deviceMemory ? `, at least ${device.deviceMemory} gigabytes of memory` : ""}.`,
		`Storage ${(usage / gigabyte).toFixed(1)} of ${(quota / gigabyte).toFixed(0)} gigabytes in use.`,
		`Computer core running for ${hours(performance.now() / 1000)}.`,
		`Language model ${languageModelLoaded() ? "online" : "not installed"}.`,
		`${loaded} of ${Object.keys(voices).length} voices online.`,
		`${memoryFiles().length} files in the memory banks, ${activeTimers()} timers and reminders set.`
	].join("\n"));
}

// a diagnostic of the computer itself: "run a diagnostic", "level one diagnostic", "computer diagnostic" or "computer status"; the ship's
// own status report is a ship command
export const statusHandlers = replies({
	status_report: () => async reply => {
		reply.push(await statusReport());
	}
});

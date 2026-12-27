import { spokenDuration } from "../shared/spoken.ts";
import { replies } from "./command.ts";
import { languageModelState } from "./llm.ts";
import { memoryFiles } from "./memory.ts";
import { embedderState, languageModelSupported, type Model } from "./models.ts";
import { state } from "./state.ts";
import { voiceState, voices } from "./speech.ts";
import { activeTimers } from "./timers.ts";

const gigabyte = 1024 ** 3;

// how a model is, as the diagnostic says it
const modelStates: Record<Model<unknown>["state"], string> = { unloaded: "not installed", loading: "loading", loaded: "online", failed: "failed to load" };

// a diagnostic of the computer's own systems, as far as the browser tells them: its processors and memory, the storage it uses, how long
// it has run, its models and voices, and what it holds
function statusReport(): Promise<string> {
	const device = navigator as Navigator & { deviceMemory?: number },
			states = Object.keys(voices).map(voiceState),
			counted = (...wanted: string[]) => states.filter(voice => wanted.includes(voice)).length;
	return Promise.all([navigator.storage.estimate(), languageModelSupported()]).then(([{ usage = 0, quota = 0 }, supported]) => [
		`Condition ${state.condition === "normal" ? "green" : state.condition}.`,
		`${navigator.hardwareConcurrency} processor cores${device.deviceMemory ? `, at least ${device.deviceMemory} gigabytes of memory` : ""}.`,
		`Storage ${(usage / gigabyte).toFixed(1)} of ${(quota / gigabyte).toFixed(0)} gigabytes in use.`,
		`Computer core running for ${spokenDuration(Math.floor(performance.now() / 60000) * 60)}.`,
		`Embedding model ${modelStates[embedderState()]}.`,
		`Language model ${languageModelState() === "unloaded" && !supported ? "not supported by this browser's graphics" : modelStates[languageModelState()]}.`,
		`${counted("loaded", "busy")} of ${states.length} voices online${counted("loading") ? `, ${counted("loading")} loading` : ""}${counted("failed") ? `, ${counted("failed")} failed to load` : ""}.`,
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

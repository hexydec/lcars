import type { Command } from "./command.ts";
import { stardate } from "../shared/stardate.ts";
import { appendMemory } from "./memory.ts";
import { setMode } from "./state.ts";

// closing the personal log: "end log", "stop recording", "close the entry"
export const endLog: Command = {
	name: "end_log",
	match: said => /^(?:end|stop|close|finish|terminate)\b.*\b(?:log|recording|entry|dictation)\b/.test(said.words) ? async function* () {
		setMode("command");
		yield { type: "text", text: "Personal log closed." };
	} : null
};

// anything else said while recording is taken down as said, with the stardate and time
export const takeDown: Command = {
	name: "personal_log",
	match: said => async function* () {
		const now = new Date();
		const file = `data/logs/personal/${now.toISOString().slice(0, 10)}.md`;
		await appendMemory(file, `- **Stardate ${stardate(now)}, ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}** ${said.text}\n`);
		yield { type: "action", text: `append_memory ${file}`, confirm: null };
	}
};

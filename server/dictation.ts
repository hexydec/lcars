import { replies, type Handler } from "./command.ts";
import { stardate } from "../shared/stardate.ts";
import { appendMemory } from "./memory.ts";
import { setMode } from "./state.ts";

// opening the personal log, "begin personal log"; closing it, "end log", "stop recording", "close the entry"; and anything else said
// while recording, which is taken down as said, with the stardate and time
export const dictationHandlers: Record<string, Handler> = {
	...replies({
		start_personal_log: () => reply => {
			setMode("dictation");
			reply.push("Recording.");
		}
	}),
	end_log: () => async function* () {
		setMode("command");
		yield { type: "text", text: "Personal log closed." };
	},
	personal_log: ({ said }) => async function* () {
		const now = new Date(),
				file = `data/logs/personal/${now.toISOString().slice(0, 10)}.md`;
		await appendMemory(file, `- **Stardate ${stardate(now)}, ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}** ${said.text}\n`);
		yield { type: "action", text: `append_memory ${file}`, confirm: null };
	}
};

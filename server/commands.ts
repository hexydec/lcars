import { alertHandlers } from "./alert.ts";
import { authorisation } from "./authorise.ts";
import { say, type Handler, type Heard, type Run, type Said } from "./command.ts";
import { commsHandlers, hailWaiting } from "./comms.ts";
import { crewHandlers } from "./crew.ts";
import { destruct, destructHandlers } from "./destruct.ts";
import { dictationHandlers } from "./dictation.ts";
import { weatherHandlers } from "./info.ts";
import { model } from "./llm.ts";
import { missionHandlers, missionOwn } from "./mission.ts";
import { musicHandlers } from "./music.ts";
import { phraseCommands, reach, type Mode } from "./phrases.ts";
import { shipHandlers } from "./ship/commands.ts";
import { ship } from "./ship/model.ts";
import { asking, state } from "./state.ts";
import { statusHandlers } from "./status.ts";
import { timerHandlers } from "./timers.ts";

// the commands the language model carries out with its tools until they have handlers of their own
const toModel = ["headlines", "daylight", "sea", "calendar", "calculate", "wikipedia", "write_memory", "search_memory"];

// what carries out each command the phrase tree reaches, by name, with "model" for the language model
export const handlers: Record<string, Handler> = {
	...shipHandlers,
	...commsHandlers,
	...alertHandlers,
	...crewHandlers,
	...statusHandlers,
	...weatherHandlers,
	...musicHandlers,
	...missionHandlers,
	...dictationHandlers,
	...destructHandlers,
	...timerHandlers,
	...Object.fromEntries(toModel.map(name => [name, (heard: Heard) => model.match(heard.said)!])),
	model: ({ said }) => model.match(said)!
};

// the conditions a command is chosen by from several, such as a hail waiting to be answered
const conditions: Record<string, () => boolean> = {
	"hail waiting": hailWaiting
};

// the tree for what the computer is doing: a lost ship, the self-destruct countdown, a personal log, or taking commands
function mode(): Mode {
	return ship.lost ? "lost" : state.destruct !== null ? "countdown" : state.mode;
}

// what was said, recognised, with the name of what carries it out: the self-destruct command first, which can carry its code with it,
// then the answer to a question the computer asked, such as for the code, a code given alone, and the mission's own commands, then
// the phrase tree; once the ship is lost, only the tree for taking command of a new one
export function recognise(said: Said): { name: string; run: Run } {
	const answer = asking(),
			first = ship.lost ? [] : [destruct, ...answer ? [answer] : [], authorisation, ...mode() === "command" ? [missionOwn] : []],
			special = first.map(command => ({ name: command.name, run: command.match(said) })).find(found => found.run !== null),
			reached = special ? null : reach(mode(), said.words.split(" ").filter(Boolean));
	if (special) {
		return { name: special.name, run: special.run! };
	} else if (reached && "reply" in reached) {
		return { name: "unknown", run: say(reached.reply) };
	} else {
		const found = reached!,
				choices = found.choices.map(choice => choice.replace(/^\{(\w+)\}$/, "$1")),
				name = choices.find(choice => conditions[phraseCommands[choice]?.when ?? ""]?.() ?? true) ?? choices.at(-1)!;
		return { name, run: handlers[name]({ said, path: found.path, rest: found.rest, named: found.named }) };
	}
}

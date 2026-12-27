import { alertHandlers } from "./alert.ts";
import { authorisation } from "./authorise.ts";
import { say, type Handler, type Run, type Said } from "./command.ts";
import { commsHandlers, hailWaiting } from "./comms.ts";
import { crewHandlers } from "./crew.ts";
import { counting, destruct, destructHandlers } from "./destruct.ts";
import { dictationHandlers } from "./dictation.ts";
import { calculateHandlers } from "./calculate.ts";
import { infoHandlers, weatherHandlers } from "./info.ts";
import { freeform } from "./llm.ts";
import { memoryHandlers } from "./lookup.ts";
import { missionHandlers, missionOwn } from "./mission.ts";

import config from "./config.ts";
import { nearest } from "./examples.ts";
import { phraseCommands, reach, stripped, type Mode } from "./phrases.ts";
import { shipHandlers } from "./ship/commands.ts";
import { ship } from "./ship/model.ts";
import { onLost } from "./ship/systems.ts";
import { asking, release, setMode, state } from "./state.ts";
import { statusHandlers } from "./status.ts";
import { timerHandlers } from "./timers.ts";

// what carries out each command the phrase tree reaches, by name, with "model" for what no command takes, and "ask" for a question of
// fact the tree knows, as "who is", asking about the words after it
export const handlers: Record<string, Handler> = {
	...shipHandlers,
	...commsHandlers,
	...alertHandlers,
	...crewHandlers,
	...statusHandlers,
	...weatherHandlers,

	...missionHandlers,
	...dictationHandlers,
	...destructHandlers,
	...timerHandlers,
	...infoHandlers,
	...calculateHandlers,
	...memoryHandlers,
	model: ({ said }) => freeform(said),
	ask: ({ said, rest }) => freeform(said, rest)
};

// the conditions a command is chosen by from several, such as a hail waiting to be answered
const conditions: Record<string, () => boolean> = {
	"hail waiting": hailWaiting
};

// the tree for what the computer is doing: a lost ship, the self-destruct countdown, a personal log, or taking commands
function mode(): Mode {
	return ship.lost ? "lost" : counting() ? "countdown" : state.mode;
}

// once the ship is lost, nothing asked of it is waiting, and the computer of the next ship takes commands
onLost(() => {
	release();
	setMode("command");
});

// whether a command's condition holds, such as a hail waiting to be answered, or it has none
function holds(name: string): boolean {
	return conditions[phraseCommands[name]?.when ?? ""]?.() ?? true;
}

// what was said, recognised, with the name of what carries it out and the commands it may be instead by their examples: the
// self-destruct command first, which can carry its code with it, then the answer to a question the computer asked, such as for the
// code, a code given alone, and the mission's own commands, then the phrase tree, a branch it stops in or asks through, as "what is", being
// any of its own commands, and words it doesn't know at all any command it reaches; once the ship is lost, only the tree for taking command
// of a new one
export function recognise(said: Said): { name: string; run: Run; within: string[] } {
	const answer = asking(),
			first = ship.lost ? [] : [destruct, ...answer ? [answer] : [], authorisation, ...mode() === "command" ? [missionOwn] : []],
			special = first.map(command => ({ name: command.name, run: command.match(said) })).find(found => found.run !== null),
			reached = special ? null : reach(mode(), said.words.split(" ").filter(Boolean));
	if (special) {
		return { name: special.name, run: special.run!, within: [] };
	} else if (reached && "reply" in reached) {
		return { name: "unknown", run: say(reached.reply), within: reached.within.filter(holds) };
	} else {
		const found = reached!,
				choices = found.choices.map(choice => choice.replace(/^\{(\w+)\}$/, "$1")),
				name = choices.find(holds) ?? choices.at(-1)!;
		return { name, run: handlers[name]({ said, path: found.path, rest: found.rest, named: found.named, exact: true }), within: name === "model" || name === "ask" ? found.within.filter(holds) : [] };
	}
}

// what was said, recognised by the phrase tree, or else as the command whose example it is nearest, when near enough, rather than
// going to the language model or saying the reply of a branch the tree stopped in; those take it when nothing is near enough, or the
// examples can't be embedded
export function recognised(said: Said): Promise<{ name: string; run: Run }> {
	const found = recognise(said),
			words = stripped(said.words.split(" ").filter(Boolean)).join(" ");
	return !found.within.length || !words ? Promise.resolve(found) : nearest(found.within, words)
		.then(match => {
			console.log(`Nearest command to "${words}": ${match ? `${match.name}, ${match.score.toFixed(3)}` : "none"}`);
			return match && match.score >= config.commands.minScore ? { name: match.name, run: handlers[match.name]({ said, path: [], rest: "", named: {}, exact: false }) } : found;
		})
		.catch((error: Error) => {
			console.error(`Recognising by example failed: ${error.message}`);
			return found;
		});
}

import { alert } from "./alert.ts";
import { authorisation } from "./authorise.ts";
import type { Command } from "./command.ts";
import { answer, commsCommands } from "./comms.ts";
import { crew } from "./crew.ts";
import { destruct, lockdown } from "./destruct.ts";
import { endLog, takeDown } from "./dictation.ts";
import { weather } from "./info.ts";
import { model } from "./llm.ts";
import { missionCommands } from "./mission.ts";
import { musicControl, play } from "./music.ts";
import { shipCommands } from "./ship/commands.ts";
import { asking, state, type Mode } from "./state.ts";
import { status } from "./status.ts";

// the commands of each mode, tried in order, the first that recognises what was said carrying it out: codes first, so they never
// reach the personal log or the model, then answering a hail, before a mission takes the words, and the language model last,
// answering anything else
const modes: Record<Mode, Command[]> = {
	command: [authorisation, answer, ...missionCommands, ...commsCommands, ...shipCommands, weather, crew, play, alert, status, musicControl, model],
	dictation: [authorisation, endLog, takeDown]
};

// while the self-destruct sequence runs, nothing else is carried out
const countdown: Command[] = [authorisation, lockdown];

// the commands that can be given now: the self-destruct command, which can carry its code with it, the answer to a question
// the computer asked, such as for the code, then the commands of the mode it is in
export function commands(): Command[] {
	const answer = asking();
	return [destruct, ...answer ? [answer] : [], ...state.destruct === null ? modes[state.mode] : countdown];
}

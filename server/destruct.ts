import { check, locked } from "./auth.ts";
import config from "./config.ts";
import { broadcast, setCondition, state } from "./events.ts";
import { withhold, type Event } from "./llm.ts";
import { controlMusic, musicPlayer } from "./music.ts";

// "self-destruct", "auto-destruct" or "destruct sequence", anywhere in what was said
const destructPattern = /\b(?:auto|self)[\s-]*destruct(?:ion)?\b|\bdestruct sequence\b/i;
const cancelPattern = /\b(?:cancel|abort|terminate|stop|halt|disengage|deactivate|belay|end)\b/i;

// the command itself, removed from what follows "authorisation" to leave the code
const commandPattern = /\b(?:(?:initiate|activate|begin|start|engage|set|cancel|abort|terminate|stop|halt|disengage|deactivate|belay|end)\s+)?(?:the\s+)?(?:(?:auto|self)[\s-]*)?destruct(?:ion)?(?:\s+sequence)?\b/gi;

let timer: NodeJS.Timeout | undefined;

// "4 minutes 55 seconds"
function spoken(seconds: number): string {
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return [minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "", rest ? `${rest} ${rest === 1 ? "second" : "seconds"}` : ""].filter(Boolean).join(" ");
}

// the code given in the same breath as the command, as in "initiate self-destruct, authorisation Picard four seven alpha"
function codeIn(text: string): string {
	const [, after = ""] = /\bauthori[sz](?:ation|e)\b(.*)$/is.exec(text) ?? [];
	return after.replace(commandPattern, " ").trim();
}

// the warp core overloads: the sequence ends and the interface shows the detonation
function detonate(): void {
	state.destruct = null;
	broadcast({ type: "destruct", remaining: null, detonated: true });
	setCondition("normal");
}

async function* initiate(): AsyncGenerator<Event> {
	const seconds = config.selfDestruct.minutes * 60;
	yield { type: "log", question: "Initiate self-destruct sequence." };
	yield { type: "action", text: "self_destruct", direct: true };
	if (musicPlayer().queue.length > 0) {
		controlMusic("stop");
	}
	state.destruct = Date.now() + seconds * 1000;
	timer = setTimeout(detonate, seconds * 1000);
	broadcast({ type: "destruct", remaining: seconds * 1000, detonated: false });

	// the warning is spoken after the klaxon, so the time given allows for it
	yield { type: "text", text: `Warning: self-destruct sequence has been initiated. Warp core overload in ${spoken(seconds - config.selfDestruct.announceDelay)}. There will be no further audio warnings.` };
}

async function* terminate(): AsyncGenerator<Event> {
	yield { type: "log", question: "Cancel self-destruct sequence." };
	yield { type: "action", text: "cancel_self_destruct", direct: true };
	clearTimeout(timer);
	state.destruct = null;
	broadcast({ type: "destruct", remaining: null, detonated: false });
	yield { type: "text", text: "Self-destruct sequence has been terminated." };
}

// carry out the command when the code given with it is accepted, or hold it until the code is given
async function* authorised(code: string, question: string, run: () => AsyncGenerator<Event>): AsyncGenerator<Event> {
	const outcome = code ? check(code) : locked() ? "locked" : "none";
	if (outcome === "granted") {
		yield* run();
	} else if (outcome === "none") {
		yield* withhold(question, run);
	} else if (outcome === "rejected") {
		yield { type: "text", text: "Authorisation code rejected." };
	} else {
		yield { type: "text", text: "Authorisation failed. Restricted access is locked." };
	}
}

// the self-destruct command, starting or cancelling the sequence, always with the authorisation code
export function destructCommand(question: string): (() => AsyncGenerator<Event>) | null {
	if (destructPattern.test(question)) {
		const before = question.replace(/\bauthori[sz](?:ation|e)\b.*$/is, "");
		const cancel = cancelPattern.test(before) || (question.match(commandPattern) ?? []).some(phrase => cancelPattern.test(phrase));
		const code = codeIn(question);
		return async function* () {
			if (cancel && state.destruct === null) {
				yield { type: "text", text: "No self-destruct sequence is active." };
			} else if (!cancel && state.destruct !== null) {
				yield { type: "text", text: "Self-destruct sequence is already in progress." };
			} else {
				yield* authorised(code, cancel ? "Cancel self-destruct sequence." : "Initiate self-destruct sequence.", cancel ? terminate : initiate);
			}
		};
	}
	return null;
}

// every other command while the sequence runs
export async function* refuse(): AsyncGenerator<Event> {
	yield { type: "text", text: "Unable to comply. Self-destruct sequence in progress." };
}

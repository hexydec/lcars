import { spokenDuration } from "../shared/spoken.ts";
import { authorised } from "./authorise.ts";
import { say, type Command, type Event, type Handler } from "./command.ts";
import config from "./config.ts";
import { broadcast, onConnect } from "./events.ts";
import { loseShip, onLost } from "./ship/systems.ts";
import { setCondition } from "./state.ts";

// "self-destruct", "auto-destruct" or "destruct sequence"
const destructPattern = /\b(?:auto|self)[\s-]*destruct(?:ion)?\b|\bdestruct sequence\b/i;
const cancelPattern = /\b(?:cancel|abort|terminate|stop|halt|disengage|deactivate|belay|end)\b/i;

// the command itself, which can follow the code, as in "authorisation Picard four seven alpha, initiate self-destruct"
const commandPattern = /\b(?:(?:initiate|activate|begin|start|engage|set|cancel|abort|terminate|stop|halt|disengage|deactivate|belay|end)\s+)?(?:the\s+)?(?:(?:auto|self)[\s-]*)?destruct(?:ion)?(?:\s+sequence)?\b/gi;

// the self-destruct sequence: idle, or counting down to when it ends
type Countdown = { state: "idle" } | { state: "counting"; ends: number };

let countdown: Countdown = { state: "idle" },
		timer: ReturnType<typeof setTimeout> | undefined;

// the time left of the sequence, for the interface
function remaining(): number | null {
	return countdown.state === "counting" ? countdown.ends - Date.now() : null;
}

// the one place the sequence changes: counting down to the warp core overloading, telling the interface the time left
function count(next: Countdown): void {
	clearTimeout(timer);
	countdown = next;
	if (next.state === "counting") {
		timer = setTimeout(detonate, next.ends - Date.now());
	}
	broadcast({ type: "destruct", remaining: remaining() });
}

// whether the sequence is counting down
export function counting(): boolean {
	return countdown.state === "counting";
}

// the warp core overloads: the ship is lost, which ends the sequence, and the interface shows the explosion
function detonate(): void {
	loseShip("destroyed");
	setCondition("normal");
}

// start the sequence, unless it started while the code was awaited, the warning spoken after the klaxon, so the time given allows for it
async function* initiate(): AsyncGenerator<Event> {
	const seconds = config.selfDestruct.minutes * 60;
	if (countdown.state === "counting") {
		yield { type: "text", text: "Self-destruct sequence is already in progress." };
	} else {
		yield { type: "log", question: "Initiate self-destruct sequence." };
		yield { type: "action", text: "self_destruct", confirm: "klaxon" };
		count({ state: "counting", ends: Date.now() + seconds * 1000 });
		yield { type: "text", text: `Warning: self-destruct sequence has been initiated. Warp core overload in ${spokenDuration(seconds - config.selfDestruct.announceDelay)}. There will be no further audio warnings.` };
	}
}

// stop the sequence, unless it stopped while the code was awaited
async function* terminate(): AsyncGenerator<Event> {
	if (countdown.state === "idle") {
		yield { type: "text", text: "No self-destruct sequence is active." };
	} else {
		yield { type: "log", question: "Cancel self-destruct sequence." };
		yield { type: "action", text: "cancel_self_destruct", confirm: "executed" };
		count({ state: "idle" });
		yield { type: "text", text: "Self-destruct sequence has been terminated." };
	}
}

// starting or cancelling the self-destruct sequence, always with the authorisation code, given with the command or after it
export const destruct: Command = {
	name: "self_destruct",
	match: said => {
		const whole = `${said.text} ${said.code ?? ""}`;
		const named = destructPattern.test(whole);
		const cancel = cancelPattern.test(said.text) || (whole.match(commandPattern) ?? []).some(phrase => cancelPattern.test(phrase));
		const code = said.code?.replace(commandPattern, " ").trim() ?? null;
		if (named && cancel && countdown.state === "idle") {
			return say("No self-destruct sequence is active.");
		} else if (named && !cancel && countdown.state === "counting") {
			return say("Self-destruct sequence is already in progress.");
		} else if (named) {
			return () => authorised(code, cancel ? "Cancel self-destruct sequence." : "Initiate self-destruct sequence.", cancel ? terminate : initiate);
		}
		return null;
	}
};

// starting or cancelling the sequence as the phrase tree reaches it, which the command above has always taken first, and every other
// command while the sequence runs
export const destructHandlers: Record<string, Handler> = {
	self_destruct: ({ said }) => destruct.match(said) ?? say("Unable to comply."),
	cancel_destruct: ({ said }) => destruct.match(said) ?? say("Unable to comply."),
	lockdown: () => say("Unable to comply. Self-destruct sequence in progress.")
};

// the sequence ends when the ship is lost, however it is lost, and a browser connecting is told the time left
onLost(() => {
	if (countdown.state === "counting") {
		count({ state: "idle" });
	}
});
onConnect(send => send({ type: "destruct", remaining: remaining() }));

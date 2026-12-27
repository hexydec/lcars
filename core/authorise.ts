import { check, locked } from "./auth.ts";
import { say, type Command, type Event, type Run } from "./command.ts";
import { ask, release } from "./state.ts";
import { cancels } from "./words.ts";

// how long the computer waits for the code
const holdFor = 60000;

// the answer to a request for the code: whatever is said next is the code, which carries on with the request it was asked for
function codeFor(question: string, resume: Run): Command {
	const answer: Command = {
		name: "authorisation",
		match: said => async function* () {
			const outcome = cancels.test(said.text) ? "cancelled" : await check(`${said.text} ${said.code ?? ""}`);
			if (outcome === "granted") {
				release(true);
				yield { type: "log", question };
				yield { type: "text", text: "Authorisation accepted. " };
				yield* resume();
			} else if (outcome === "rejected") {
				ask({ state: "code", answer }, holdFor);
				yield { type: "secret" };
				yield { type: "text", text: "Authorisation code rejected." };
			} else if (outcome === "locked") {
				release();
				yield { type: "text", text: "Authorisation failed. Restricted access is locked." };
			} else {
				release();
				yield { type: "text", text: "Authorisation cancelled." };
			}
		}
	};
	return answer;
}

// hold a request until the user gives their authorisation code
function* withhold(question: string, resume: Run): Generator<Event> {
	ask({ state: "code", answer: codeFor(question, resume) }, holdFor);
	yield { type: "secret" };
	yield { type: "text", text: "Authorisation required." };
}

// carry out a restricted request when the code given with it is accepted, or hold it until the code is given
export async function* authorised(code: string | null, question: string, run: Run): AsyncGenerator<Event> {
	const outcome = code ? await check(code) : locked() ? "locked" : "none";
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

// a code given when no request is waiting for one, as in "authorisation Picard four seven alpha" or "command authorisation ..."
export const authorisation: Command = {
	name: "authorisation",
	match: said => said.code !== null && /^(?:command)?$/.test(said.words) ? say("No request is awaiting authorisation.") : null
};

import { composePrompt, withContext } from "../../server/prompt.ts";
import { definitionsFor, type Definition } from "../../server/tool-definitions.ts";
import { chance, pick } from "./random.ts";
import type { World } from "./world.ts";

export type Call = { name: string; arguments: Record<string, string> };

export type Message =
	| { role: "system" | "user"; content: string }
	| { role: "assistant"; content: string; tool_calls?: { type: "function"; function: Call }[] }
	| { role: "tool"; name: string; content: string };

// one training conversation: the tools offered and the messages, ending with the computer's last turn
export type Example = { category: string; tools: Definition[]; messages: Message[] };

// what the computer does in a turn: call tools and read their results, or reply in words
export type Step = { calls: Call[]; results: string[] } | { reply: string };

// one request and what the computer does with it, with what the user heard at the end, for later turns' history;
// a request that ends with a direct tool's call is answered by the tool's result, spoken as it is
export type Scenario = {
	category: string;
	say: string;
	recalled?: string[];
	steps: Step[];
	heard: string;
};

export type Turn = { role: "user" | "assistant"; content: string };

export function call(name: string, args: Record<string, string> = {}): Call {
	return { name, arguments: args };
}

// a tool step with a single call
export function use(name: string, args: Record<string, string>, result: string): Step {
	return { calls: [call(name, args)], results: [result] };
}

export function reply(text: string): Step {
	return { reply: text };
}

// the words as speech recognition gives them: lower case without punctuation, sometimes with a filler word first;
// otherwise as typed, with a capital and sometimes a full stop or question mark
export function voice(text: string): string {
	const spoken = chance(0.6);
	const words = text.trim();
	if (spoken) {
		const plain = words.toLowerCase().replace(/[.,!?;:"]/g, "").replace(/\s+/g, " ").trim();
		return chance(0.08) ? `${pick(["um", "uh", "okay", "so", "right"])} ${plain}` : plain;
	}
	const typed = words.charAt(0).toUpperCase() + words.slice(1);
	return /[.?!]$/.test(typed) ? typed : chance(0.5) ? typed + (/^(what|when|where|who|how|is|are|do|does|did|can|could|will|would|should|which)\b/i.test(words) ? "?" : ".") : typed;
}

// the messages for a scenario in its world, after any history, through each of its steps
export function messagesFor(world: World, history: Turn[], scenario: Scenario): Message[] {
	const messages: Message[] = [
		{ role: "system", content: composePrompt(world.ship, "", world.directives, world.index) },
		...history,
		{ role: "user", content: withContext(scenario.say, scenario.recalled ?? [], world.now) }
	];
	for (const step of scenario.steps) {
		if ("reply" in step) {
			messages.push({ role: "assistant", content: step.reply });
		} else {
			messages.push({ role: "assistant", content: "", tool_calls: step.calls.map(item => ({ type: "function", function: item })) });
			step.calls.forEach((item, i) => messages.push({ role: "tool", name: item.name, content: step.results[i] }));
		}
	}
	return messages;
}

// a training conversation, ending at the computer's last turn
export function conversation(world: World, history: Turn[], scenario: Scenario): Example {
	const messages = messagesFor(world, history, scenario);

	// a direct tool's result is spoken as it is, so the conversation ends at the call
	while (messages.at(-1)!.role === "tool") {
		messages.pop();
	}
	return { category: scenario.category, tools: definitionsFor(world.place, world.feeds), messages };
}

// a time as the context gives it and the replies say it: 24 hour HH:MM
export function clock(date: Date): string {
	return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function isoDate(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function addDays(date: Date, days: number): Date {
	const next = new Date(date);
	next.setDate(next.getDate() + days);
	return next;
}

export function longDate(date: Date): string {
	return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

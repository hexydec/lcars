import "./setup.ts";
import { hear, type Event } from "../server/command.ts";
import { recognise } from "../server/commands.ts";
import { handler } from "../server/pipeline.ts";

// the name of the command that would carry out what was said
export function route(text: string): string {
	return recognise(hear(text)).name;
}

// carry out what was said, giving the words of the reply and every event
export async function run(text: string): Promise<{ reply: string; events: Event[] }> {
	const events = await Array.fromAsync(handler([], text));
	return { reply: events.flatMap(event => event.type === "text" ? [event.text] : []).join("").trim(), events };
}

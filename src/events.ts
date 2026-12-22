import { listen, type PushEvent } from "./api.ts";

// what the interface hears: events pushed by the computer core, and a reply finishing
export type Signal = PushEvent | { type: "replied" };

type Handler = (event: Signal) => void;

const handlers = new Map<Signal["type"], Handler[]>();

// run a handler for every event of a type
export function on<T extends Signal["type"]>(type: T, handler: (event: Extract<Signal, { type: T }>) => void): void {
	handlers.set(type, [...handlers.get(type) ?? [], handler as Handler]);
}

// pass an event to the handlers for its type
export function signal(event: Signal): void {
	handlers.get(event.type)?.forEach(handler => handler(event));
}

// start receiving the computer core's events, once every part of the interface is listening for them
export function connect(): void {
	listen(signal);
}

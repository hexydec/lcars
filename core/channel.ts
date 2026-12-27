// things pushed one at a time, such as a reply's events or the pieces the language model writes, taken in order as they come by
// reading the channel's items, which end once it is closed and all it holds is taken

// a channel: holding what is pushed until it is taken, its reader waiting for the next, or closed, with what it still holds, anything
// pushed after it is closed dropped
type Flow<T> =
	| { state: "holding"; held: T[] }
	| { state: "waiting"; wake: () => void }
	| { state: "closed"; held: T[] };

export type Channel<T> = { push: (item: T) => void; close: () => void; items: AsyncGenerator<T> };

export function channel<T>(): Channel<T> {
	let flow: Flow<T> = { state: "holding", held: [] };

	// the one place the channel changes, waking its reader when it was waiting
	const change = (next: Flow<T>): void => {
		const was = flow;
		flow = next;
		if (was.state === "waiting") {
			was.wake();
		}
	};

	// each item in turn, waiting for the next until the channel is closed and holds nothing
	async function* items(): AsyncGenerator<T> {
		while (flow.state !== "closed" || flow.held.length) {
			if (flow.state !== "waiting" && flow.held.length) {
				const [first, ...rest] = flow.held;
				change({ ...flow, held: rest });
				yield first;
			} else {
				await new Promise<void>(wake => change({ state: "waiting", wake }));
			}
		}
	}

	return {
		push: item => {
			if (flow.state === "waiting") {
				change({ state: "holding", held: [item] });
			} else if (flow.state === "holding") {
				change({ state: "holding", held: [...flow.held, item] });
			}
		},
		close: () => {
			if (flow.state !== "closed") {
				change({ state: "closed", held: flow.state === "holding" ? flow.held : [] });
			}
		},
		items: items()
	};
}

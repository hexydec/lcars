// a seeded random number generator, so the same seed always gives the same data
let state = 1;

export function seed(value: number): void {
	state = value >>> 0 || 1;
}

// mulberry32: a small, fast generator with a good spread
export function random(): number {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function chance(probability: number): boolean {
	return random() < probability;
}

// a whole number from low to high, both included
export function between(low: number, high: number): number {
	return low + Math.floor(random() * (high - low + 1));
}

export function pick<T>(items: readonly T[]): T {
	return items[Math.floor(random() * items.length)];
}

// several different items, in random order
export function sample<T>(items: readonly T[], count: number): T[] {
	return shuffle(items).slice(0, count);
}

export function shuffle<T>(items: readonly T[]): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

// pick by weight, from [weight, item] pairs
export function weighted<T>(items: readonly (readonly [number, T])[]): T {
	const total = items.reduce((sum, [weight]) => sum + weight, 0);
	let roll = random() * total;
	for (const [weight, item] of items) {
		roll -= weight;
		if (roll < 0) {
			return item;
		}
	}
	return items[items.length - 1][1];
}

// fill {name} slots in a template
export function fill(template: string, values: Record<string, string>): string {
	return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

// how any craft takes a hit, the ship or a vessel alike: its shields absorb what they have charge for, its hull plating takes a share
// off the rest, less as it wears, and the structural integrity field more while it is on; what gets through weakens the hull, and may
// knock out one of its parts or breach a deck, more likely the harder the hit and the weaker the hull

// the parts of a craft a hit can knock out
export type Part = "warp" | "impulse" | "weapons" | "shields" | "sensors" | "communications" | "integrity";

// what each part is called, and whether it is spoken of as many, as in "the impulse engines are"
const parts: Record<Part, { name: string; many: boolean }> = {
	warp: { name: "warp drive", many: false },
	impulse: { name: "impulse engines", many: true },
	weapons: { name: "weapons", many: true },
	shields: { name: "shield generator", many: false },
	sensors: { name: "sensors", many: true },
	communications: { name: "communications", many: true },
	integrity: { name: "structural integrity field", many: false }
};

// a craft's state as hits change it: whether its shields are raised and how much energy they hold, its hull integrity and the
// condition of its plating, each from 0 to 100 percent, its breached decks, the parts knocked out, whether its structural integrity
// field is on, and when it was last hit, in milliseconds
export type Craft = {
	shields: boolean;
	charge: number;
	hull: number;
	plating: number;
	breaches: number[];
	offline: Part[];
	integrity: boolean;
	struck: number;
};

// how a craft is built: how much energy its shields hold, how fast they recharge each second once it hasn't been hit for so many
// seconds, how much energy takes its hull from whole to failing, the share of a hit its plating takes off when whole and its
// structural integrity field while it is on, how likely a hit is to knock something out for each percent of hull it takes, and its
// number of decks
export type Build = {
	capacity: number;
	recharge: number;
	delay: number;
	strength: number;
	plating: number;
	integrity: number;
	failure: number;
	decks: number;
};

// what a hit did: the energy the shields absorbed, whether that left them empty, the hull integrity it took, and the part it knocked
// out or the deck it breached, if any
export type Outcome = { absorbed: number; emptied: boolean; lost: number; failed: Part | null; breached: number | null };

// every part a hit can knock out, in order
export const allParts = Object.keys(parts) as Part[];

// a part's name, such as "warp drive"
export function partName(part: Part): string {
	return parts[part].name;
}

// the parts knocked out, as said: "Warp drive and sensors are offline."
export function offlineList(offline: Part[]): string {
	const names = offline.map(partName),
			listed = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
	return offline.length ? `${listed[0].toUpperCase()}${listed.slice(1)} ${offline.length > 1 || parts[offline[0]].many ? "are" : "is"} offline.` : "";
}

// a part coming back, as said: "Warp drive is back online."
export function onlineSaid(part: Part): string {
	const name = parts[part].name;
	return `${name[0].toUpperCase()}${name.slice(1)} ${parts[part].many ? "are" : "is"} back online.`;
}

// whether a part of a craft is working
export function working(craft: Craft, part: Part): boolean {
	return !craft.offline.includes(part);
}

// whether a craft's shields are up: raised, with the shield generator working
export function shielded(craft: Craft): boolean {
	return craft.shields && working(craft, "shields");
}

// what a hit that gets through breaks: a deck that is still sealed, as breaches are twice as likely, or a part that is still working,
// or nothing when there is nothing left to break
function breakdown(craft: Craft, build: Build): { part: Part | null; deck: number | null } {
	const decks = Array.from({ length: build.decks }, (_, i) => i + 1).filter(deck => !craft.breaches.includes(deck)),
			options = [...decks.flatMap(deck => [{ part: null, deck }, { part: null, deck }]), ...(Object.keys(parts) as Part[]).filter(part => working(craft, part)).map(part => ({ part, deck: null }))];
	return options[Math.floor(Math.random() * options.length)] ?? { part: null, deck: null };
}

// hit a craft with so much energy at a moment, changing its state, and say what the hit did; a share of it can pass through the
// shields, as a weapon adapted to their frequency does, though they spend their energy on it all the same
export function hit(craft: Craft, build: Build, power: number, now: number, bypass = 0): Outcome {
	const drained = shielded(craft) ? Math.min(craft.charge, power) : 0,
			absorbed = drained * (1 - bypass),
			through = power - absorbed,
			plated = through * (1 - build.plating * craft.plating / 100),
			braced = craft.integrity && working(craft, "integrity") ? plated * (1 - build.integrity) : plated,
			lost = Math.min(craft.hull, braced / build.strength * 100),
			chance = Math.min(0.9, build.failure * lost * (1 + (100 - craft.hull + lost) / 50)),
			broken = lost > 0 && Math.random() < chance ? breakdown(craft, build) : { part: null, deck: null };

	// the shields drain, the plating wears with what reaches it, the hull weakens, and what broke is knocked out or breached
	craft.charge -= drained;
	craft.plating = Math.max(0, craft.plating - through / build.strength * 100);
	craft.hull -= lost;
	craft.struck = now;
	craft.offline = broken.part ? [...craft.offline, broken.part] : craft.offline;
	craft.breaches = broken.deck ? [...craft.breaches, broken.deck].sort((a, b) => a - b) : craft.breaches;
	return { absorbed, emptied: drained > 0 && craft.charge <= 0, lost, failed: broken.part, breached: broken.deck };
}

// the shields recharge a second's worth, while they are raised and working and the craft hasn't been hit for a while
export function recharge(craft: Craft, build: Build, now: number): void {
	if (shielded(craft) && now - craft.struck >= build.delay * 1000) {
		craft.charge = Math.min(build.capacity, craft.charge + build.recharge);
	}
}

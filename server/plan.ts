import { allRooms, fullName, roomTypes, type Deck, type Person, type Room, type RoomType } from "../shared/settings.ts";
import { parseDay, stardate } from "../shared/stardate.ts";
import config from "./config.ts";

// how a room of each kind is said after "is", such as "on the bridge"
const phrases: Record<RoomType, string> = {
	bridge: "on the bridge",
	engineering: "in engineering",
	galley: "in the galley",
	astrometrics: "in astrometrics",
	holodeck: "on the holodeck",
	tenForward: "in Ten Forward",
	cargoBay: "in the cargo bay",
	quarters: "in the guest quarters",
	bathroom: "in the bathroom",
	toilet: "in the toilet"
};

// a crew member as named in a possessive, such as "Captain Morgan", or their name alone without a rank
function shortName(person: Person): string {
	return person.rank ? `${person.rank} ${person.name.split(" ").at(-1)}` : person.name;
}

// where a room is, as said: quarters by who sleeps there, and a room the ship has more than one of by its deck
export function placeName(room: Room, deck: number, decks: Deck[] = config.ship.decks, crew: Person[] = config.crew): string {
	const occupants = crew.filter(person => person.quarters === room.id).map(shortName),
			shared = allRooms(decks).filter(item => item.room.type === room.type).length > 1;
	if (room.type === "quarters" && occupants.length) {
		return `in ${occupants.length === 1 ? occupants[0] : `${occupants.slice(0, -1).join(", ")} and ${occupants.at(-1)}`}'s quarters`;
	} else {
		return `${phrases[room.type]}${shared ? ` on deck ${deck}` : ""}`;
	}
}

// the ship's decks and crew for the chat prompt, kept short as it is read with every request
export function describeShip(): string {
	const decks = config.ship.decks.map((deck, i) => `- Deck ${i + 1}: ${deck.rooms.length ? deck.rooms.map(room => room.type === "quarters" ? placeName(room, i + 1).replace(/^in /, "") : roomTypes[room.type]).join(", ") : "no rooms"}.`),
			crew = config.crew.map(person => `- ${fullName(person)}${person.bio ? `: ${person.bio}` : "."}`);
	return [
		`# Ship and crew`,
		`The ${config.ship.name} was built on stardate ${built()}. It has ${config.ship.decks.length} decks, numbered from the top, each with a turbolift at the stern and a corridor to the bow.`,
		...decks,
		"The crew:",
		...crew
	].join("\n");
}

// the ship as the computer describes it: when it was built, how many decks it has, its maximum warp and who its captain is
export function shipSaid(): string {
	const decks = config.ship.decks.length,
			captain = config.crew.find(person => person.rank.toLowerCase() === "captain");
	return `The ${config.ship.name} was built on stardate ${built()}. It has ${decks} ${decks === 1 ? "deck" : "decks"}, and a maximum speed of warp ${config.ship.maxWarp}. ${captain ? `Its captain is ${fullName(captain)}.` : "It has no captain."}`;
}

// the stardate the ship was built, from the date set for it
function built(): string {
	return stardate(parseDay(config.ship.built)!);
}

// the ship's name, when it was built, its decks and who sleeps where, for the ship's schematic
export function plan(): { name: string; built: string; decks: Deck[]; crew: Person[] } {
	return { name: config.ship.name, built: built(), decks: config.ship.decks, crew: config.crew };
}

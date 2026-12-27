// the settings the setup panel shows and saves, the same on the computer core and on screen

export const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Day = typeof days[number];

// the kinds of room, and what each is called on screen
export const roomTypes = {
	bridge: "Bridge",
	engineering: "Engineering",
	galley: "Galley",
	astrometrics: "Astrometrics",
	holodeck: "Holodeck",
	tenForward: "Ten Forward",
	cargoBay: "Cargo bay",
	quarters: "Quarters",
	bathroom: "Bathroom",
	toilet: "Toilet"
} as const;
export type RoomType = keyof typeof roomTypes;

// how much of its deck's ring a room of each size takes, against the others
export const sizes = { small: 1, medium: 2, large: 3 } as const;
export type Size = keyof typeof sizes;

export type Room = { id: string; type: RoomType; size: Size };

// decks are numbered from the top, deck 1 being the first; each has a turbolift at its centre, so it is not a room
export type Deck = { rooms: Room[] };

// where a person is at certain times: a room's id, "quarters" for their own quarters, or "away" for not on board;
// a range that passes midnight belongs to the day it starts on
export type Rule = { days: Day[]; from: string; to: string; place: string };

// a crew member, the id of the quarters they sleep in, if any, and their schedule
export type Person = { name: string; rank: string; bio: string; quarters: string | null; schedule: Rule[] };

// the settings the setup panel edits: the ship and its crew, the home town the weather is for, a new authorisation code, empty to keep
// the one set, and whether one is set
export type Settings = {
	ship: { name: string; built: string; decks: Deck[] };
	crew: Person[];
	home: string;
	code: string;
	coded: boolean;
};

// a crew member's name with their rank, as they are called
export function fullName(person: Person): string {
	return [person.rank, person.name].filter(Boolean).join(" ");
}

// the rooms of every deck, with their deck number
export function allRooms(decks: Deck[]): { room: Room; deck: number }[] {
	return decks.flatMap((deck, i) => deck.rooms.map(room => ({ room, deck: i + 1 })));
}

// a room as listed on screen, such as "Galley, deck 2" or "Quarters (Alex Morgan), deck 3"
export function roomLabel(room: Room, deck: number, crew: Person[]): string {
	const occupants = crew.filter(person => person.quarters === room.id).map(person => person.name);
	return `${roomTypes[room.type]}${occupants.length ? ` (${occupants.join(", ")})` : ""}, deck ${deck}`;
}

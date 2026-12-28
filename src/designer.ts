import { roomTypes, sizes, type Deck, type Room, type RoomType, type Settings, type Size } from "../shared/settings.ts";
import { checkBox, choose, element, make, pill } from "./dom.ts";

const list = element<HTMLOListElement>(".lcars__decks"),
		typeChoices = Object.entries(roomTypes),
		sizeChoices = Object.keys(sizes).map(size => [size, size.charAt(0).toUpperCase() + size.slice(1)] as [string, string]);

// clear what refers to rooms that have gone: who slept there, and schedule entries there, which must then be chosen again
function forget(settings: Settings, ids: string[]): void {
	settings.crew.forEach(person => {
		if (person.quarters !== null && ids.includes(person.quarters)) {
			person.quarters = null;
		}
		person.schedule.filter(rule => ids.includes(rule.place)).forEach(rule => rule.place = "");
	});
}

// who sleeps in a room of quarters, each crew member sleeping in one at most
function occupants(settings: Settings, room: Room, redraw: () => void): HTMLElement {
	const box = make("div", "lcars__occupants");
	if (settings.crew.length) {
		box.append(make("span", "lcars__occupants-label", "Occupants"), ...settings.crew.map(person => checkBox(person.name || "Unnamed", person.quarters === room.id, checked => {
			person.quarters = checked ? room.id : null;
			redraw();
		})));
	} else {
		box.textContent = "Add crew to assign these quarters.";
	}
	return box;
}

// a room: its type, size and a button to remove it, then who sleeps there if it is quarters
function roomRow(settings: Settings, deck: Deck, room: Room, redraw: () => void): HTMLLIElement {
	const row = make("li", "lcars__room-row");
	row.append(
		choose("Room type", typeChoices, room.type, value => {
			room.type = value as RoomType;
			settings.crew.filter(person => person.quarters === room.id && room.type !== "quarters").forEach(person => person.quarters = null);
			redraw();
		}),
		choose("Size", sizeChoices, room.size, value => room.size = value as Size),
		pill("Remove", "lcars__pill--red lcars__pill--small", () => {
			deck.rooms.splice(deck.rooms.indexOf(room), 1);
			forget(settings, [room.id]);
			redraw();
		})
	);
	if (room.type === "quarters") {
		row.append(occupants(settings, room, redraw));
	}
	return row;
}

// a new room, with an id that schedules and quarters refer to it by
export function newRoom(): Room {
	return { id: crypto.randomUUID().slice(0, 8), type: "quarters", size: "medium" };
}

// every deck from the top, each headed by its number and its buttons, with its rooms under headings for their columns
export function drawDecks(settings: Settings): void {
	const redraw = () => drawDecks(settings);
	list.replaceChildren(...settings.ship.decks.map((deck, i) => {
		const item = make("li", "lcars__deck"),
				head = make("div", "lcars__deck-head"),
				columns = make("div", "lcars__rooms-head"),
				rooms = make("ol", "lcars__rooms");
		head.append(
			make("span", "lcars__deck-title", `Deck ${i + 1}`),
			pill("Add room", "lcars__pill--blue lcars__pill--small", () => {
				deck.rooms.push(newRoom());
				redraw();
			}),
			pill("Remove deck", "lcars__pill--red lcars__pill--small", () => {
				settings.ship.decks.splice(i, 1);
				forget(settings, deck.rooms.map(room => room.id));
				redraw();
			})
		);
		columns.append(make("span", "", "Room"), make("span", "", "Size"));
		rooms.append(...deck.rooms.map(room => roomRow(settings, deck, room, redraw)));
		item.append(head, ...deck.rooms.length ? [columns, rooms] : [make("p", "lcars__deck-empty", "No rooms yet.")]);
		return item;
	}));
}

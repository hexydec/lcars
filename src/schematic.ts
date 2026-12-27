import { fullName, roomTypes, sizes, type Deck, type Room, type RoomType } from "../shared/settings.ts";
import type { PartView } from "../shared/view.ts";
import { shipPlan, type Plan, type PlanFocus, type Ship } from "./api.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { addEntry } from "./log.ts";
import { register } from "./panels.ts";
import { chirp } from "./sounds.ts";

type Point = [number, number];

// a room's place on the deck plan: the side of the corridor it is on, where its wall against the corridor runs from and to along it,
// how far its outer part reaches each way over any small room it takes the space behind, and whether it is a small room that only
// goes out to the middle of its side
type Placed = { room: Room; below: boolean; from: number; to: number; outerFrom: number; outerTo: number; shallow: boolean };

const svg = "http://www.w3.org/2000/svg",
		panel = element(".lcars__panel--ship"),
		side = panel.querySelector<SVGSVGElement>(".lcars__schematic-side")!,
		deckPlan = panel.querySelector<SVGSVGElement>(".lcars__schematic-plan")!,

		// the deck plan's oval, half its length and half its width, half the corridor's width, the turbolift, and where a small room ends
		halfLength = 250,
		halfWidth = 150,
		corridor = 22,
		liftSide = 44,
		liftX = -halfLength + 46,
		middle = corridor + (halfWidth - corridor) / 2,

		// the floor beside the corridor from the stern to each point along it, to give each room the share of floor its size asks for
		floor = Array.from({ length: halfLength + 1 }, (_, i) => -halfLength + i * 2).reduce((list: Point[], x) => {
			list.push([x, (list.at(-1)?.[1] ?? 0) + Math.max(0, edge(x) - corridor) * 2]);
			return list;
		}, []);


// the ship's condition as the side view shows it: its hull and plating, its shields and the energy they hold, its breached decks, each
// of its parts and whether its structural integrity field is on
type Condition = Pick<Ship, "hull" | "plating" | "shields" | "charge" | "breaches" | "parts" | "integrity">;

// the plan: not loaded, being loaded, or loaded, as it only changes when the computer core restarts
type Planned = { state: "none" } | { state: "loading" } | { state: "loaded"; shown: Plan };

// a line of the status board: what it is, how it stands, and how well, as a level the board colours it by
type Status = { name: string; value: string; level: "good" | "fair" | "bad" | "off" };

// the plan, the deck shown, the ship's condition as last sent, and the rooms the computer pointed out, as in "where is Remy", with who
// is in each, until the panel is left
let plan: Planned = { state: "none" },
		selected = 0,
		condition: Condition | null = null,
		pointed: PlanFocus["rooms"] = [];

// the parts drawn on the side view, by the callout that names them: the warp drive's coils and core, the impulse engines, and the
// sensors in the deflector dish
const drawnParts: Record<string, string> = { "Warp coils": "warp", "Warp core": "warp", "Impulse engines": "impulse", "Deflector dish": "sensors" };

// how a part stands, or null when it is working or the ship's condition isn't known yet
function failure(part: string): PartView["status"] | null {
	const status = condition?.parts.find(item => item.part === part)?.status ?? "online";
	return status === "online" ? null : status;
}

// a shape of a part drawn on the side view, marked as failed while its part is knocked out
function partShape<K extends keyof SVGElementTagNameMap>(tag: K, part: string, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
	return shape(tag, { ...attributes, class: `${attributes.class}${failure(part) ? " lcars__schematic--failed" : ""}` });
}

// a callout for a part of the ship, red and saying how it stands while the part drawn there is knocked out
function partCallout(callout: Callout): Callout {
	const status = failure(drawnParts[callout.text] ?? "");
	return status ? { ...callout, detail: status === "repairing" ? "Repairing" : "Offline", colour: "red" } : callout;
}

// how the shields are shown: off when down, and by how much energy they hold when up, as a percentage
export function shieldLevel(shields: boolean, charge: number): Status["level"] {
	return !shields ? "off" : charge >= 50 ? "good" : charge > 0 ? "fair" : "bad";
}

// the status board: the hull and its plating, the shields, then each part, working, offline or being repaired
function statuses(shown: Condition): Status[] {
	const hull = Math.round(shown.hull),
			plating = Math.round(shown.plating),
			charge = Math.round(shown.charge);
	return [
		{ name: "Hull integrity", value: `${hull}%`, level: hull === 100 ? "good" : hull >= 50 ? "fair" : "bad" },
		{ name: "Hull plating", value: `${plating}%`, level: plating === 100 ? "good" : plating >= 50 ? "fair" : "bad" },
		{ name: "Shields", value: shown.shields ? `${charge}%` : "Down", level: shieldLevel(shown.shields, charge) },
		...shown.parts.map((part): Status => ({
			name: part.name,
			value: part.status === "online" && part.part === "integrity" && shown.integrity ? "Maximum" : part.status,
			level: part.status === "online" ? "good" : part.status === "repairing" ? "fair" : "bad"
		}))
	];
}

// the status board as rows of pills under the side view, from a point down, so many to a row
function board(shown: Condition, top: number): SVGGElement[] {
	const perRow = 5,
			width = 252,
			gap = 12,
			height = 40;
	return statuses(shown).map((status, i) => {
		const x = 40 + (i % perRow) * (width + gap),
				y = top + Math.floor(i / perRow) * (height + gap),
				group = shape("g", { class: `lcars__system lcars__system--${status.level}` });
		group.append(
			shape("rect", { x, y, width, height, rx: height / 2 }),
			shape("text", { class: "lcars__system-name", x: x + 20, y: y + height / 2 }, status.name),
			shape("text", { class: "lcars__system-value", x: x + width - 20, y: y + height / 2 }, status.value)
		);
		return group;
	});
}

// a new SVG element with its attributes and text
function shape<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>, text: string = ""): SVGElementTagNameMap[K] {
	const node = document.createElementNS(svg, tag);
	Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
	node.textContent = text;
	return node;
}

function points(list: [number, number][]): string {
	return list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

// a deck that can be picked by clicking it, or with the keyboard
function pickable(group: SVGGElement, index: number): SVGGElement {
	group.addEventListener("click", () => pick(index));
	group.addEventListener("keydown", event => {
		if (event.key === "Enter" || event.key === " ") {
			pick(index);
		}
	});
	return group;
}

// a deck picked on screen, which sounds as the menu buttons do
function pick(index: number): void {
	chirp("screen");
	select(index);
}

// a label for part of the ship: where the part is, what it is called, more detail after the name, its colour, and its deck, if a deck
type Callout = { x: number; y: number; text: string; detail: string; colour: string; deck: number | null };

// a deck's rooms as listed in its label, such as "Bridge, Quarters ×2"
function summary(deck: Deck): string {
	const counts = new Map<RoomType, number>();
	deck.rooms.forEach(room => counts.set(room.type, (counts.get(room.type) ?? 0) + 1));
	return [...counts].map(([type, count]) => count > 1 ? `${roomTypes[type]} ×${count}` : roomTypes[type]).join(", ") || "No rooms";
}

// a label's line: up or down from the part it names, round a corner, then across to the label
function leader(x: number, y: number, rowY: number, endX: number): string {
	const corner = Math.min(14, Math.abs(rowY - y) / 2),
			turn = rowY < y ? rowY + corner : rowY - corner,
			across = endX > x ? x + corner : x - corner;
	return `M ${x.toFixed(1)} ${y.toFixed(1)} V ${turn.toFixed(1)} Q ${x.toFixed(1)} ${rowY} ${across.toFixed(1)} ${rowY} H ${endX}`;
}

// a column of labels, each joined to the part it names; the parts are taken from left to right down the rows, so no two lines cross
function callouts(list: Callout[], firstRow: number, step: number, labelX: number): SVGGElement[] {
	const right = labelX > Math.max(...list.map(callout => callout.x));
	return [...list].sort((a, b) => a.x - b.x).map((callout, i) => {
		const rowY = firstRow + i * step,
				textX = labelX + (right ? 18 : -18),
				text = shape("text", { class: `lcars__callout-text lcars__callout-text--${right ? "start" : "end"}`, x: textX, y: rowY }),
				group = shape("g", { class: `lcars__callout lcars__callout--${callout.colour}` });
		text.append(shape("tspan", {}, callout.text));
		if (callout.detail) {
			text.append(shape("tspan", { class: "lcars__callout-detail", x: textX, dy: "1.3em" }, callout.detail));
		}
		group.append(
			shape("path", { d: leader(callout.x, callout.y, rowY, labelX + (right ? -12 : 12)) }),
			shape("circle", { cx: callout.x.toFixed(1), cy: callout.y.toFixed(1), r: 4 }),
			shape("circle", { cx: labelX, cy: rowY, r: 8 }),
			text
		);
		if (callout.deck !== null) {
			group.setAttribute("tabindex", "0");
			group.setAttribute("role", "button");
			group.classList.add("lcars__callout--deck");
			pickable(group, callout.deck);
		}
		return group;
	});
}

// the side view, as a schematic with the bow to the right: the decks in the saucer, the engineering hull behind and below it holding the
// systems no room goes in, and a warp nacelle above, each part labelled, with the parts knocked out and the breached decks in red, and
// the status board below once the ship's condition is known
function drawSide(shown: Plan): void {
	const count = shown.decks.length,
			topStep = 44,
			bottomStep = 32,
			band = Math.min(30, 150 / count),
			rx = 240,
			ry = band * count / 2,
			cx = 740,
			firstTop = 96,
			cy = firstTop + (count + 2) * topStep + 24 + ry,
			nacelleY = cy - ry - 46,
			hullY = cy + ry + 56,
			firstBottom = hullY + 72,
			statsY = firstBottom + 6 * bottomStep + 34,
			boardY = statsY + 34,
			deckX = (i: number) => cx + (count > 1 ? i / (count - 1) - 0.5 : 0) * rx * 0.8,
			breached = (i: number) => condition?.breaches.includes(i + 1) ?? false,
			decks = shape("g", { "clip-path": "url(#lcars-saucer)" }),
			defs = shape("defs", {}),
			clip = shape("clipPath", { id: "lcars-saucer" }),
			coils = Array.from({ length: 16 }, (_, i) => partShape("rect", "warp", { class: "lcars__schematic-coil", x: 100 + i * 21, y: nacelleY + 7, width: 15, height: 14, rx: 2 })),
			core = shape("g", {}),
			rooms = shown.decks.reduce((total, deck) => total + deck.rooms.length, 0);
	clip.append(shape("ellipse", { cx, cy, rx, ry }));
	defs.append(clip);
	decks.append(...shown.decks.map((deck, i) => {
		const group = shape("g", { class: `lcars__schematic-deck${i === selected ? " lcars__schematic-deck--selected" : ""}${breached(i) ? " lcars__schematic-deck--breached" : ""}` });
		group.append(shape("title", {}, `Deck ${i + 1}: ${breached(i) ? "Hull breach. " : ""}${summary(deck)}`), shape("rect", { x: cx - rx, y: cy - ry + i * band, width: rx * 2, height: band }));
		return pickable(group, i);
	}));
	core.append(
		shape("rect", { class: "lcars__schematic-detail", x: 366, y: hullY - 20, width: 30, height: 40 }),
		...[-10, 0, 10].map(dy => shape("line", { class: "lcars__schematic-detail", x1: 370, y1: hullY + dy, x2: 392, y2: hullY + dy }))
	);
	side.setAttribute("viewBox", `0 0 1360 ${condition ? boardY + 2 * 52 : statsY + 26}`);
	side.replaceChildren(
		defs,
		shape("text", { class: "lcars__schematic-title", x: 40, y: 50 }, shown.name),
		shape("polygon", { class: "lcars__schematic-outline", points: points([[300, hullY - 26], [362, hullY - 26], [242, nacelleY + 28], [184, nacelleY + 28]]) }),
		shape("rect", { class: "lcars__schematic-outline", x: 50, y: nacelleY, width: 400, height: 28, rx: 14 }),
		...coils,
		shape("circle", { class: "lcars__schematic-bussard", cx: 450, cy: nacelleY + 14, r: 14 }),
		shape("polygon", { class: "lcars__schematic-outline", points: points([[cx - 180, cy + ry * 0.5], [cx - 90, cy + ry * 0.5], [570, hullY - 24], [490, hullY - 24]]) }),
		shape("ellipse", { class: "lcars__schematic-outline", cx: 420, cy: hullY, rx: 190, ry: 30 }),
		shape("line", { class: "lcars__schematic-detail", x1: 300, y1: hullY - 26, x2: 300, y2: hullY + 26 }),
		shape("rect", { class: "lcars__schematic-detail", x: 248, y: hullY - 16, width: 40, height: 32 }),
		shape("ellipse", { class: "lcars__schematic-detail", cx: 326, cy: hullY, rx: 18, ry: 14 }),
		core,
		partShape("rect", "warp", { class: "lcars__schematic-warp-core", x: 420, y: hullY - 26, width: 12, height: 52, rx: 4 }),
		shape("line", { class: "lcars__schematic-detail", x1: 460, y1: hullY - 28, x2: 460, y2: hullY + 28 }),
		partShape("circle", "sensors", { class: "lcars__schematic-deflector", cx: 612, cy: hullY, r: 13 }),
		partShape("rect", "impulse", { class: "lcars__schematic-bussard", x: cx - rx - 9, y: cy - 8, width: 16, height: 16, rx: 3 }),
		shape("ellipse", { class: "lcars__schematic-outline", cx, cy: cy - ry, rx: 52, ry: 12 }),
		decks,
		shape("ellipse", { class: "lcars__schematic-rim", cx, cy, rx, ry }),
		...callouts([
			{ x: 230, y: nacelleY + 14, text: "Warp coils", detail: "", colour: "blue", deck: null },
			{ x: 464, y: nacelleY + 14, text: "Bussard collector", detail: "", colour: "orange", deck: null },
			...shown.decks.map((deck, i) => ({ x: deckX(i), y: cy - ry + band * (i + 0.5), text: `Deck ${i + 1}`, detail: breached(i) ? `Hull breach · ${summary(deck)}` : summary(deck), colour: breached(i) ? "red" : i === selected ? "orange" : "lilac", deck: i }))
		].map(partCallout), firstTop, topStep, 1010),
		...callouts([
			{ x: 268, y: hullY, text: "Shuttle bay", detail: "", colour: "peach", deck: null },
			{ x: 326, y: hullY, text: "Deuterium tank", detail: "", colour: "lilac", deck: null },
			{ x: 381, y: hullY, text: "Computer core", detail: "", colour: "sky", deck: null },
			{ x: 426, y: hullY, text: "Warp core", detail: "", colour: "blue", deck: null },
			{ x: cx - rx - 1, y: cy, text: "Impulse engines", detail: "", colour: "peach", deck: null },
			{ x: 625, y: hullY, text: "Deflector dish", detail: "", colour: "sky", deck: null }
		].map(partCallout), firstBottom, bottomStep, 220),
		shape("text", { class: "lcars__schematic-stats", x: 40, y: statsY }, `Built: stardate ${shown.built} · Decks: ${count} · Rooms: ${rooms} · Crew: ${shown.crew.length}`),
		...condition ? board(condition, boardY) : []
	);
}

// how far the deck reaches from the corridor's centre line at a point along it
function edge(x: number): number {
	return halfWidth * Math.sqrt(Math.max(0, 1 - (x / halfLength) ** 2));
}

// the point along the corridor by which a share of one side's floor, from 0 to 1, has been passed from the stern
function along(share: number): number {
	const wanted = share * floor.at(-1)![1];
	return (floor.find(([, total]) => total >= wanted - 0.001) ?? floor.at(-1)!)[0];
}

// how many rooms go along the top: those whose middle comes before halfway round the deck by size, at least one, and leaving at least
// one for the bottom when there are two or more
function halfway(rooms: Room[]): number {
	const total = rooms.reduce((sum, room) => sum + sizes[room.size], 0);
	let passed = 0;
	const before = rooms.filter(room => {
		passed += sizes[room.size];
		return passed - sizes[room.size] / 2 < total / 2;
	}).length;
	return Math.min(Math.max(before, 1), Math.max(rooms.length - 1, 1));
}

// the rooms clockwise from the turbolift: along the top from stern to bow, then along the bottom back again, each side holding about
// half the deck by size; a small room beside a larger one on its side only goes out halfway, and the larger one takes the space behind it
function arrange(rooms: Room[]): Placed[] {
	const split = halfway(rooms),
			sides = [rooms.slice(0, split), rooms.slice(split)];
	return sides.flatMap((list, below) => {
		const behind = list.map((room, i) => {
					const before = list[i - 1],
							after = list[i + 1],
							larger = !after || (before && sizes[before.size] >= sizes[after.size]) ? i - 1 : i + 1;
					return room.size === "small" && list[larger] && sizes[list[larger].size] > sizes.small ? larger : null;
				}),
				shares = list.map((room, i) => behind[i] !== null ? 2 : Math.max(1, sizes[room.size] - behind.filter(target => target === i).length)),
				sum = shares.reduce((all, share) => all + share, 0);
		let passed = 0;
		const spans = shares.map(share => {
			const start = passed / sum;
			passed += share;
			return below ? { from: along(1 - passed / sum), to: along(1 - start) } : { from: along(start), to: along(passed / sum) };
		});
		return list.map((room, i) => {
			const outer = behind.reduce((span, target, index) => target !== i ? span : {
				from: Math.min(span.from, spans[index].from),
				to: Math.max(span.to, spans[index].to)
			}, spans[i]);
			return { room, below: below === 1, from: spans[i].from, to: spans[i].to, outerFrom: outer.from, outerTo: outer.to, shallow: behind[i] !== null };
		});
	});
}

// a room's outline: square to the corridor and its neighbours, stepping round any small room it takes the space behind, and running
// past the oval's edge, which cuts it to the curve; a small room only goes out to the middle of its side
function outline(placed: Placed): string {
	const sign = placed.below ? 1 : -1,
			inner = sign * corridor,
			mid = sign * middle,
			outer = sign * (halfWidth + 10),
			{ from, to, outerFrom, outerTo } = placed,
			corners: Point[] = placed.shallow
				? [[from, inner], [to, inner], [to, mid], [from, mid]]
				: [
					[from, inner], [to, inner],
					...outerTo > to ? [[to, mid], [outerTo, mid], [outerTo, outer]] as Point[] : [[to, outer]] as Point[],
					...outerFrom < from ? [[outerFrom, outer], [outerFrom, mid], [from, mid]] as Point[] : [[from, outer]] as Point[]
				];
	return `M ${corners.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L ")} Z`;
}

// a label of one or more lines, then the names of those who sleep there in their own colour, centred on a point and squeezed to fit a width
function label(lines: string[], [x, y]: Point, width: number, names: string[] = []): SVGTextElement {
	const text = shape("text", { class: "lcars__schematic-label", x: x.toFixed(1), y: y.toFixed(1) }),
			all = [...lines, ...names];
	text.append(...all.map((line, i) => {
		const span = shape("tspan", { x: x.toFixed(1), dy: i ? "1.15em" : `${-(all.length - 1) * 0.575}em`, class: i < lines.length ? "" : "lcars__schematic-occupant" }, line);
		if (line.length * 6 > width) {
			span.setAttribute("textLength", String(Math.max(10, width)));
			span.setAttribute("lengthAdjust", "spacingAndGlyphs");
		}
		return span;
	}));
	return text;
}

// a door from the corridor, in the middle of a room's wall against it
function door(placed: Placed): SVGLineElement {
	const centre = (placed.from + placed.to) / 2,
			half = Math.min(9, (placed.to - placed.from) / 3),
			y = (placed.below ? 1 : -1) * corridor;
	return shape("line", { class: "lcars__schematic-door", x1: (centre - half).toFixed(1), y1: y, x2: (centre + half).toFixed(1), y2: y });
}

// a room on the deck plan, labelled with its type, who sleeps there and who the computer pointed out in it, and marked when it was
function roomShape(placed: Placed, shown: Plan): SVGGElement {
	const { room } = placed,
			name = roomTypes[room.type],
			found = pointed.find(item => item.id === room.id),
			occupants = [...new Set([...shown.crew.filter(person => person.quarters === room.id).map(fullName), ...found?.people ?? []])],
			centre = (placed.from + placed.to) / 2,
			reach = placed.shallow ? (middle - corridor) / 2 : (Math.min(edge(centre), halfWidth) - corridor) / 2,
			group = shape("g", { class: `lcars__schematic-room lcars__room--${room.type}${found ? " lcars__schematic-room--pointed" : ""}` });
	group.append(
		shape("title", {}, [name, ...occupants].join(": ")),
		shape("path", { d: outline(placed) }),
		label(name.length > 9 ? name.split(" ") : [name], [centre, (placed.below ? 1 : -1) * (corridor + reach)], placed.to - placed.from - 10, occupants)
	);
	return group;
}

// the deck plan: an oval deck with the turbolift at the stern and a corridor straight across to the bow, the rooms either side of it
function drawPlan(shown: Plan): void {
	const deck = shown.decks[selected],
			placed = arrange(deck.rooms),
			defs = shape("defs", {}),
			clip = shape("clipPath", { id: "lcars-deck" }),
			inside = shape("g", { "clip-path": "url(#lcars-deck)" }),
			lift = shape("g", { class: "lcars__schematic-lift" });
	clip.append(shape("ellipse", { rx: halfLength, ry: halfWidth }));
	defs.append(clip);
	inside.append(
		shape("rect", { class: "lcars__schematic-corridor", x: liftX, y: -corridor, width: halfLength - liftX, height: corridor * 2 }),
		...placed.map(item => roomShape(item, shown)),
		...placed.map(door)
	);
	lift.append(shape("rect", { x: liftX - liftSide / 2, y: -liftSide / 2, width: liftSide, height: liftSide, rx: 6 }), label(["Turbo", "lift"], [liftX, 0], liftSide - 8));
	deckPlan.setAttribute("viewBox", `${-halfLength - 10} ${-halfWidth - 44} ${halfLength * 2 + 20} ${halfWidth * 2 + 88}`);
	deckPlan.replaceChildren(
		defs,
		shape("ellipse", { class: "lcars__schematic-saucer", rx: halfLength, ry: halfWidth }),
		inside,
		lift,
		shape("ellipse", { class: "lcars__schematic-rim", rx: halfLength, ry: halfWidth }),
		shape("text", { class: "lcars__schematic-centre", y: -halfWidth - 24 }, `Deck ${selected + 1}`),
		shape("text", { class: "lcars__schematic-name", y: halfWidth + 26 }, placed.length ? shown.name : "No rooms")
	);
}

// show one deck's plan
function select(index: number): void {
	selected = index;
	if (plan.state === "loaded") {
		drawSide(plan.shown);
		drawPlan(plan.shown);
	}
}

// the one place the plan changes, shown once loaded on the deck the computer pointed out, if any
function change(next: Planned): void {
	plan = next;
	if (next.state === "loaded") {
		select(pointedDeck(next.shown));
	}
}

// the ship's condition as the computer core sends it, redrawing the side view when anything it shows has changed
on("ship", ({ ship }) => {
	const next: Condition = { hull: ship.hull, plating: ship.plating, shields: ship.shields, charge: ship.charge, breaches: ship.breaches, parts: ship.parts, integrity: ship.integrity },
			changed = !condition || JSON.stringify(statuses(next)) !== JSON.stringify(statuses(condition)) || next.breaches.join() !== condition.breaches.join();
	condition = next;
	if (changed && plan.state === "loaded") {
		drawSide(plan.shown);
	}
});

// the deck holding the first of the rooms the computer pointed out, or the deck already shown
function pointedDeck(shown: Plan): number {
	const deck = shown.decks.findIndex(item => item.rooms.some(room => room.id === pointed[0]?.id));
	return deck < 0 ? selected : deck;
}

// the rooms the computer points out on the ship's plan, as in "where is Remy", on their deck once the plan is loaded
on("panel", ({ focus }) => {
	if (focus && "rooms" in focus) {
		pointed = focus.rooms;
		if (plan.state === "loaded") {
			select(pointedDeck(plan.shown));
		}
	}
});

// load the plan from the computer core, forgetting it after a failure so it is tried again
function loadPlan(): void {
	change({ state: "loading" });
	shipPlan()
		.then(shown => change({ state: "loaded", shown }))
		.catch((error: Error) => {
			change({ state: "none" });
			addEntry("error", error.message);
		});
}

// load the plan again when the ship or crew are saved in setup, once it has been loaded
on("settings", () => {
	if (plan.state === "loaded") {
		loadPlan();
	}
});

// load the plan as the panel is shown, until it has loaded once, trying again after a failure; leaving the panel forgets the rooms
register("ship", panel, element<HTMLButtonElement>("[data-action=ship]"), visible => {
	if (visible && plan.state === "none") {
		loadPlan();
	} else if (!visible) {
		pointed = [];
		select(selected);
	}
});

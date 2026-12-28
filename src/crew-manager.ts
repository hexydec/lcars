import { allRooms, roomLabel, type Day, type Person, type Rule, type Settings } from "../shared/settings.ts";
import { checkBox, choose, element, make, pill, textBox } from "./dom.ts";

const list = element<HTMLOListElement>(".lcars__crew"),

		// the days in the order they are shown, from Monday
		week: [Day, string][] = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];

// where a schedule entry can place someone: their own quarters, off the ship, or any room
function places(settings: Settings, rule: Rule): [string, string][] {
	return [
		...rule.place === "" ? [["", "Choose a place"] as [string, string]] : [],
		["quarters", "Own quarters"],
		["away", "Not on board"],
		...allRooms(settings.ship.decks).map(({ room, deck }) => [room.id, roomLabel(room, deck, settings.crew)] as [string, string])
	];
}

// a schedule entry: the days, each a toggle, the times from and to, the place, and a button to remove it
function ruleRow(settings: Settings, person: Person, rule: Rule, redraw: () => void): HTMLLIElement {
	const row = make("li", "lcars__rule"),
			days = make("div", "lcars__rule-days"),
			times = make("div", "lcars__rule-times");
	days.append(...week.map(([day, label]) => {
		const toggle = checkBox(label, rule.days.includes(day), checked => {
			rule.days = checked ? [...rule.days, day] : rule.days.filter(item => item !== day);
		});
		toggle.classList.add("lcars__day");
		return toggle;
	}));
	times.append(
		textBox("From", rule.from, value => rule.from = value, "time"),
		make("span", "lcars__rule-to", "to"),
		textBox("To", rule.to, value => rule.to = value, "time")
	);
	row.append(
		days,
		times,
		choose("Place", places(settings, rule), rule.place, value => rule.place = value),
		pill("Remove", "lcars__pill--red lcars__pill--small", () => {
			person.schedule.splice(person.schedule.indexOf(rule), 1);
			redraw();
		})
	);
	return row;
}

// where a crew member sleeps, which is chosen on the Decks page
function quartersNote(settings: Settings, person: Person): string {
	const found = allRooms(settings.ship.decks).find(({ room }) => room.id === person.quarters);
	return found ? `Quarters: ${roomLabel(found.room, found.deck, settings.crew)}` : "No quarters. Assign them on the Decks page.";
}

// a crew member: their name, rank, bio and quarters, then their schedule under its heading, with a button to add to it
function personItem(settings: Settings, person: Person, redraw: () => void): HTMLLIElement {
	const item = make("li", "lcars__person"),
			head = make("div", "lcars__person-head"),
			rank = textBox("Rank", person.rank, value => person.rank = value),
			bio = make("textarea", "lcars__field-input lcars__person-bio"),
			scheduleHead = make("div", "lcars__schedule-head"),
			schedule = make("ol", "lcars__schedule");
	rank.setAttribute("list", "lcars-ranks");
	head.append(
		textBox("Name", person.name, value => person.name = value),
		rank,
		pill("Remove", "lcars__pill--red lcars__pill--small", () => {
			settings.crew.splice(settings.crew.indexOf(person), 1);
			redraw();
		})
	);
	scheduleHead.append(
		make("span", "lcars__setup-legend", "Schedule"),
		pill("Add entry", "lcars__pill--blue lcars__pill--small", () => {
			person.schedule.push({ days: ["mon", "tue", "wed", "thu", "fri"], from: "09:00", to: "17:00", place: "quarters" });
			redraw();
		})
	);
	bio.value = person.bio;
	bio.placeholder = "Bio";
	bio.rows = 2;
	bio.addEventListener("input", () => person.bio = bio.value);
	schedule.append(...person.schedule.map(rule => ruleRow(settings, person, rule, redraw)));
	item.append(
		head,
		bio,
		make("p", "lcars__person-quarters", quartersNote(settings, person)),
		scheduleHead,
		...person.schedule.length ? [schedule] : [make("p", "lcars__person-quarters", "No schedule entries.")]
	);
	return item;
}

// every crew member
export function drawCrew(settings: Settings): void {
	list.replaceChildren(...settings.crew.map(person => personItem(settings, person, () => drawCrew(settings))));
}

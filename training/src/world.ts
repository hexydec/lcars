import { between, chance, pick, sample, shuffle } from "./random.ts";

// made-up places, people and facts for the training data; none of it comes from the real memory banks or private settings

export const homes = [
	"London", "Leeds", "Bristol", "Edinburgh", "Cardiff", "Manchester", "Brighton", "Plymouth", "York", "Norwich", "Glasgow", "Belfast",
	"Dublin", "Exeter", "Bath", "Cambridge", "Oxford", "Inverness", "Aberdeen", "Swansea", "Liverpool", "Newcastle", "Southampton", "Penzance",
	"Boston", "Seattle", "Toronto", "Sydney", "Auckland", "Oslo", "Amsterdam", "San Francisco", "Vancouver", "Cape Town"
];

export const otherPlaces = [
	"Paris", "Tokyo", "New York", "Rome", "Berlin", "Madrid", "Lisbon", "Reykjavik", "Chicago", "Los Angeles", "Mumbai", "Cairo",
	"Nairobi", "Singapore", "Hong Kong", "Copenhagen", "Stockholm", "Vienna", "Prague", "Athens", "Barcelona", "Venice", "Zurich", "Geneva",
	"Leeds", "Bristol", "Edinburgh", "Cardiff", "Manchester", "Brighton", "York", "Glasgow", "Cornwall", "the Lake District", "Snowdonia", "Skye"
];

export const people = ["Anna", "Tom", "Sarah", "James", "Priya", "Oliver", "Grace", "Daniel", "Chloe", "Ben", "Hannah", "Sam", "Lucy", "Jack", "Emily", "Noah", "Zara", "Leo", "Maya", "Owen", "Isla", "Ravi", "Freya", "Callum"];
export const pets = ["Biscuit", "Pepper", "Luna", "Rufus", "Bramble", "Ziggy", "Nala", "Toffee", "Mochi", "Bear", "Pip", "Hazel"];
export const surnames = ["Patel", "Okafor", "Lindqvist", "Morgan", "Chen", "Hughes", "Novak", "Reyes", "Byrne", "Ahmed", "Kowalski", "Fraser"];

export const crew = [
	{ name: "Picard", rank: "Captain", file: "picard" },
	{ name: "Riker", rank: "Commander", file: "riker" },
	{ name: "Data", rank: "Lieutenant Commander", file: "data" },
	{ name: "La Forge", rank: "Lieutenant Commander", file: "la-forge" },
	{ name: "Worf", rank: "Lieutenant", file: "worf" },
	{ name: "Troi", rank: "Counsellor", file: "troi" },
	{ name: "Crusher", rank: "Doctor", file: "crusher" },
	{ name: "O'Brien", rank: "Chief", file: "obrien" },
	{ name: "Barclay", rank: "Lieutenant", file: "barclay" },
	{ name: "Ro", rank: "Ensign", file: "ro" }
];

export const ships = ["USS Saratoga", "USS Endeavour", "USS Hood", "USS Lexington", "USS Bozeman", "USS Sutherland", "USS Concorde", "USS Ajax"];

// a fact the user can tell the computer, ask about later, or change: where it is kept, how it is said, stored, asked and answered
export type FactKind = {
	key: string;
	file: string;
	title: string;
	about: string;
	values: () => string;
	tell: string[];
	stored: string;
	ask: string[];
	answer: string;
	query: string;
	change: string[];
};

const drinks = ["Earl Grey tea", "black coffee", "peppermint tea", "hot chocolate", "orange juice", "sparkling water", "green tea", "lemonade", "a flat white", "ginger beer"];
const colours = ["blue", "green", "purple", "red", "yellow", "orange", "teal", "silver", "black", "burgundy"];
const foods = ["lasagne", "Thai green curry", "fish and chips", "sushi", "mushroom risotto", "roast chicken", "pizza", "ramen", "paella", "a full English breakfast"];
const genres = ["jazz", "classical", "drum and bass", "folk", "eighties pop", "blues", "techno", "country", "opera", "indie rock"];
const books = ["Dune", "Pride and Prejudice", "The Hobbit", "Frankenstein", "Moby Dick", "Brave New World", "Jane Eyre", "The Martian", "Emma", "Treasure Island"];
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const allergies = ["penicillin", "peanuts", "shellfish", "cats", "pollen", "latex", "wasp stings", "dairy"];
const spots = ["the kitchen drawer", "the hallway cupboard", "under the stairs", "the garage", "the blue box in the study", "the shed", "the top shelf in the pantry", "the glovebox"];
const animals = ["cat", "dog", "rabbit", "tortoise", "parrot", "hamster"];
const cars = ["a green estate car", "a silver hatchback", "a red electric car", "a white van", "a black saloon", "a blue convertible"];
const holonovels = ["Sherlock Holmes holonovels", "Dixon Hill mysteries", "the Captain Proton programme", "the Vulcan meditation programme", "the Klingon calisthenics programme"];
const crewDrinks = ["Earl Grey tea", "prune juice", "Klingon raktajino", "synthehol", "hot chocolate", "Saurian brandy", "coffee, black"];

const birthday = () => `${between(1, 28)} ${pick(months)}`;

export const factKinds: FactKind[] = [
	{
		key: "drink", file: "data/personal/preferences.md", title: "Preferences", about: "the user's likes and dislikes", values: () => pick(drinks),
		tell: ["my favourite drink is {v}", "remember that my favourite drink is {v}", "remember i like {v} best", "note that my favourite drink is {v}", "for the record my favourite drink is {v}"],
		stored: "Favourite drink: {v}.", ask: ["what's my favourite drink", "what do i like to drink", "do you know my favourite drink", "what drink do i like best", "remind me what my favourite drink is"],
		answer: "Your favourite drink is {v}.", query: "favourite drink", change: ["actually my favourite drink is {v} now", "change my favourite drink to {v}", "update my favourite drink to {v}", "my favourite drink is now {v}"]
	},
	{
		key: "colour", file: "data/personal/preferences.md", title: "Preferences", about: "the user's likes and dislikes", values: () => pick(colours),
		tell: ["my favourite colour is {v}", "remember that my favourite colour is {v}", "store this my favourite colour is {v}"],
		stored: "Favourite colour: {v}.", ask: ["what's my favourite colour", "what colour do i like best", "do you remember my favourite colour"],
		answer: "Your favourite colour is {v}.", query: "favourite colour", change: ["my favourite colour is {v} now", "change my favourite colour to {v}"]
	},
	{
		key: "food", file: "data/personal/preferences.md", title: "Preferences", about: "the user's likes and dislikes", values: () => pick(foods),
		tell: ["my favourite food is {v}", "remember that i love {v} more than anything", "note down that my favourite meal is {v}"],
		stored: "Favourite food: {v}.", ask: ["what's my favourite food", "what's my favourite meal", "what food do i like best"],
		answer: "Your favourite food is {v}.", query: "favourite food", change: ["my favourite food is {v} now", "update my favourite food to {v}"]
	},
	{
		key: "music", file: "data/personal/preferences.md", title: "Preferences", about: "the user's likes and dislikes", values: () => pick(genres),
		tell: ["i really like {v}", "remember that my favourite kind of music is {v}", "my favourite music is {v}"],
		stored: "Favourite music: {v}.", ask: ["what music do i like", "what's my favourite kind of music", "what sort of music am i into"],
		answer: "Your favourite music is {v}.", query: "favourite music", change: ["my favourite music is {v} these days", "change my favourite music to {v}"]
	},
	{
		key: "book", file: "data/personal/preferences.md", title: "Preferences", about: "the user's likes and dislikes", values: () => pick(books),
		tell: ["my favourite book is {v}", "remember that my favourite novel is {v}"],
		stored: "Favourite book: {v}.", ask: ["what's my favourite book", "which book do i like best"],
		answer: "Your favourite book is {v}.", query: "favourite book", change: ["my favourite book is {v} now", "update my favourite book to {v}"]
	},
	{
		key: "birthday", file: "data/personal/details.md", title: "Personal details", about: "the user's personal details", values: birthday,
		tell: ["my birthday is on {v}", "remember that my birthday is {v}", "note that i was born on {v}"],
		stored: "Birthday: {v}.", ask: ["when's my birthday", "what date is my birthday", "do you know when my birthday is"],
		answer: "Your birthday is on {v}.", query: "birthday", change: ["my birthday is actually {v}", "correct my birthday to {v}"]
	},
	{
		key: "allergy", file: "data/personal/health.md", title: "Health", about: "the user's health notes", values: () => pick(allergies),
		tell: ["i'm allergic to {v}", "remember that i have an allergy to {v}", "note that i'm allergic to {v}"],
		stored: "Allergic to {v}.", ask: ["what am i allergic to", "do i have any allergies", "what allergies do i have"],
		answer: "You are allergic to {v}.", query: "allergy", change: ["i'm not allergic to that any more it's {v}", "change my allergy to {v}"]
	},
	{
		key: "doctor", file: "data/personal/health.md", title: "Health", about: "the user's health notes", values: () => `Dr ${pick(surnames)}`,
		tell: ["my doctor is {v}", "remember that my gp is {v}", "my doctor's name is {v}"],
		stored: "Doctor: {v}.", ask: ["who's my doctor", "what's my doctor called", "what's the name of my gp"],
		answer: "Your doctor is {v}.", query: "doctor", change: ["my new doctor is {v}", "change my doctor to {v}"]
	},
	{
		key: "sister", file: "data/personal/family.md", title: "Family", about: "the user's family", values: () => pick(people),
		tell: ["my sister's name is {v}", "remember that my sister is called {v}", "my sister is {v}"],
		stored: "Sister: {v}.", ask: ["what's my sister called", "what's my sister's name", "who is my sister"],
		answer: "Your sister is called {v}.", query: "sister", change: ["my sister's name is actually {v}", "correct my sister's name to {v}"]
	},
	{
		key: "brother", file: "data/personal/family.md", title: "Family", about: "the user's family", values: () => pick(people),
		tell: ["my brother is called {v}", "remember my brother's name is {v}"],
		stored: "Brother: {v}.", ask: ["what's my brother called", "what's my brother's name"],
		answer: "Your brother is called {v}.", query: "brother", change: ["my brother's name is {v} not what you have", "change my brother's name to {v}"]
	},
	{
		key: "pet", file: "data/personal/family.md", title: "Family", about: "the user's family", values: () => `${pick(pets)}, a ${pick(animals)}`,
		tell: ["our pet is {v}", "remember we have a pet called {v}", "i have a pet named {v}"],
		stored: "Pet: {v}.", ask: ["what's my pet called", "what's the name of our pet", "what pet do i have"],
		answer: "Your pet is {v}.", query: "pet", change: ["our pet is now {v}", "change our pet to {v}"]
	},
	{
		key: "keys", file: "data/personal/home.md", title: "Home", about: "notes about the user's home", values: () => pick(spots),
		tell: ["the spare key is in {v}", "remember the spare key is kept in {v}", "note that the spare house key is in {v}"],
		stored: "Spare key: {v}.", ask: ["where's the spare key", "where do i keep the spare key", "where did i put the spare key"],
		answer: "The spare key is in {v}.", query: "spare key", change: ["i've moved the spare key to {v}", "the spare key is now in {v}"]
	},
	{
		key: "bins", file: "data/personal/home.md", title: "Home", about: "notes about the user's home", values: () => pick(weekdays),
		tell: ["the bins go out on {v}", "remember bin day is {v}", "bin collection is on {v}"],
		stored: "Bin day: {v}.", ask: ["when do the bins go out", "what day is bin day", "when is bin collection"],
		answer: "The bins go out on {v}.", query: "bin day", change: ["bin day has changed to {v}", "the bins go out on {v} now"]
	},
	{
		key: "boiler", file: "data/personal/home.md", title: "Home", about: "notes about the user's home", values: () => pick(months),
		tell: ["the boiler service is due in {v}", "remember the boiler needs servicing in {v}"],
		stored: "Boiler service due: {v}.", ask: ["when is the boiler service due", "when does the boiler need servicing"],
		answer: "The boiler service is due in {v}.", query: "boiler service", change: ["the boiler service has moved to {v}", "update the boiler service to {v}"]
	},
	{
		key: "car", file: "data/personal/details.md", title: "Personal details", about: "the user's personal details", values: () => pick(cars),
		tell: ["i drive {v}", "remember my car is {v}"],
		stored: "Car: {v}.", ask: ["what car do i drive", "what's my car"],
		answer: "You drive {v}.", query: "car", change: ["i've got a new car it's {v}", "change my car to {v}"]
	}
];

// facts about crew members, kept in data/crew/<name>.md
export function crewFact(): { member: typeof crew[number]; kind: FactKind } {
	const member = pick(crew);
	const subject = `${member.rank} ${member.name}`;
	const file = `data/crew/${member.file}.md`;
	return pick<{ member: typeof crew[number]; kind: FactKind }>([
		{
			member, kind: {
				key: `drink-${member.file}`, file, title: subject, about: `notes on ${subject}`, values: () => pick(crewDrinks),
				tell: [`${subject.toLowerCase()} likes {v}`, `remember that ${member.name.toLowerCase()} drinks {v}`, `note that ${member.name.toLowerCase()}'s favourite drink is {v}`],
				stored: "Favourite drink: {v}.", ask: [`what does ${member.name.toLowerCase()} like to drink`, `what's ${member.name.toLowerCase()}'s favourite drink`],
				answer: `${subject}'s favourite drink is {v}.`, query: `${member.name} favourite drink`, change: [`${member.name.toLowerCase()} prefers {v} now`, `change ${member.name.toLowerCase()}'s drink to {v}`]
			}
		},
		{
			member, kind: {
				key: `holo-${member.file}`, file, title: subject, about: `notes on ${subject}`, values: () => pick(holonovels),
				tell: [`${member.name.toLowerCase()} enjoys {v}`, `remember that ${subject.toLowerCase()} likes {v}`],
				stored: "Enjoys {v}.", ask: [`what does ${member.name.toLowerCase()} do in the holodeck`, `what holodeck programmes does ${member.name.toLowerCase()} like`],
				answer: `${subject} enjoys {v}.`, query: `${member.name} holodeck`, change: [`${member.name.toLowerCase()} has moved on to {v}`, `update ${member.name.toLowerCase()}'s holodeck favourite to {v}`]
			}
		},
		{
			member, kind: {
				key: `birthday-${member.file}`, file, title: subject, about: `notes on ${subject}`, values: birthday,
				tell: [`${member.name.toLowerCase()}'s birthday is {v}`, `remember that ${subject.toLowerCase()} was born on {v}`],
				stored: "Birthday: {v}.", ask: [`when is ${member.name.toLowerCase()}'s birthday`, `when's ${subject.toLowerCase()}'s birthday`],
				answer: `${subject}'s birthday is on {v}.`, query: `${member.name} birthday`, change: [`${member.name.toLowerCase()}'s birthday is actually {v}`, `correct ${member.name.toLowerCase()}'s birthday to {v}`]
			}
		}
	]);
}

// a file in the memory banks, with its title, what the index says it holds, and its lines
export type MemoryFile = { path: string; title: string; about: string; lines: string[] };

// a stored fact: its kind, its value, and the line as it appears in its file
export type Fact = { kind: FactKind; value: string; line: string };

export type World = {
	place: string;
	feeds: string[];
	now: Date;
	ship: string;
	directives: string;
	files: MemoryFile[];
	facts: Fact[];
	index: string;
};

const extraFeeds = ["science", "business", "sport", "world", "health", "entertainment"];

// the specifications of the ship, as the crew would write them in core/ship/specifications.md
function specifications(ship: string): string {
	return [
		`# ${ship}`,
		"",
		`- Class: ${pick(["Nebula", "Galaxy", "Intrepid", "Excelsior", "Akira", "Sovereign", "Miranda", "Defiant"])}`,
		`- Maximum warp: ${pick(["9.2", "9.6", "9.9", "9.975", "9.5"])}`,
		`- Crew complement: ${between(40, 1100)}`,
		`- Length: ${between(150, 690)} metres`,
		`- Decks: ${between(4, 42)}`,
		`- Commissioned: stardate ${between(40000, 48999)}.${between(1, 9)}`
	].join("\n");
}

// the core directives: the crew's own rules for the computer, and the reference files they wrote
function coreIndex(ship: string, specs: string): string {
	const rules = sample([
		"Keep replies short.",
		"Report hull breaches immediately.",
		"Use metric units unless asked otherwise.",
		"Times are given in 24 hour format.",
		"Do not discuss classified files without authorisation.",
		"Refer to the commanding officer as Captain.",
		"Log every exchange in the daily log.",
		"Prefer Celsius for temperatures."
	], between(2, 5));
	return [
		"# Core directives",
		"",
		`You are the computer aboard the ${ship}.`,
		...rules.map(rule => `- ${rule}`),
		"",
		"## Reference",
		"- core/ship/specifications.md: the ship's specifications",
		"- core/crew/roster.md: the crew roster",
		...chance(0.3) ? ["", specs] : []
	].join("\n");
}

// a world for one conversation: a home, a time, directives, and memory files holding some facts
export function makeWorld(): World {
	const ship = pick(ships);
	const now = new Date(between(2026, 2027), between(0, 11), between(1, 28), between(6, 23), between(0, 59));
	const chosen: Fact[] = [];
	for (const kind of sample(factKinds, between(2, 8))) {
		const value = kind.values();
		chosen.push({ kind, value, line: `- ${kind.stored.replace("{v}", value)}` });
	}
	for (let i = between(0, 2); i > 0; i--) {
		const { kind } = crewFact();
		if (!chosen.some(fact => fact.kind.key === kind.key)) {
			const value = kind.values();
			chosen.push({ kind, value, line: `- ${kind.stored.replace("{v}", value)}` });
		}
	}
	const byPath = new Map<string, MemoryFile>();
	for (const fact of chosen) {
		const file = byPath.get(fact.kind.file) ?? { path: fact.kind.file, title: fact.kind.title, about: fact.kind.about, lines: [] };
		file.lines.push(fact.line);
		byPath.set(fact.kind.file, file);
	}
	const files = shuffle([...byPath.values()]);
	const index = [
		"# Memory index",
		"",
		...files.map(file => `- ${file.path}: ${file.about}`),
		...chance(0.5) ? ["- data/logs/: a record of each day's exchanges"] : []
	].join("\n");
	return {
		place: pick(homes),
		feeds: ["top", ...sample(extraFeeds, between(0, 2)), ...chance(0.7) ? ["technology"] : []].filter((feed, i, all) => all.indexOf(feed) === i),
		now,
		ship,
		directives: coreIndex(ship, specifications(ship)),
		files,
		facts: chosen,
		index
	};
}

// a file as read_memory returns it
export function fileText(file: MemoryFile): string {
	return [`# ${file.title}`, "", ...file.lines, ""].join("\n");
}

// a fact as search_memory and recall give it: path:line: text, counting the title and blank line before the facts
export function searchLine(world: World, fact: Fact): string {
	const file = world.files.find(item => item.path === fact.kind.file)!;
	return `${file.path}:${file.lines.indexOf(fact.line) + 3}: ${fact.line}`;
}

export function recallLine(fact: Fact): string {
	return `${fact.kind.file}: ${fact.line}`;
}

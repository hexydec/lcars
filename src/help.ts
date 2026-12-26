import { element, make } from "./dom.ts";
import { register } from "./panels.ts";

// one thing the computer does, with what to say for it, and a note on it, if any
type Feature = { name: string; commands: string[]; note?: string };

// a section of the help: its name, a code for it, as the LCARS panels number things, what it covers, and what it does
type Section = { name: string; code: string; about: string; features: Feature[] };

const sections: Section[] = [
	{
		name: "Basics",
		code: "01-1701",
		about: "Say \"Computer\" and then a command, or type it in the box at the bottom without the wake word. Anything the computer doesn't know as a command goes to the ship's computer to answer.",
		features: [
			{ name: "Speaking", commands: ["Computer, what is the length of the ship?", "Computer, damage report"], note: "Press Voice beside the command box to switch the microphone on: it turns green. Say it as one phrase, or say \"Computer\", wait for the chirp, and give the command within eight seconds." },
			{ name: "Cancelling", commands: ["Cancel", "Never mind", "Belay that"], note: "Or press Escape, or Cancel, which takes the place of Execute while the computer is busy. Both stop anything being said too. Sound on, in the top bar, mutes the computer." },
			{ name: "Authorisation", commands: ["Run a diagnostic", "Run a diagnostic, command authorisation …"], note: "Some commands need your authorisation code: give it with the command, or when the computer says \"Authorisation required.\" It is masked in the box and never logged." },
			{ name: "Questions", commands: ["Who was Zefram Cochrane?", "What is 15 percent of 240?", "Convert 10 miles to kilometres", "What is the stardate?"] }
		]
	},
	{
		name: "Navigation",
		code: "02-4782",
		about: "The helm needs a destination, a speed and \"engage\", together or one at a time. The ship flies there in real time, with the journey shown in the top row and on the main viewer.",
		features: [
			{ name: "Courses", commands: ["Set a course for Vulcan, warp 8, engage", "Set a course for Vulcan", "Warp 8", "Engage", "Make it so", "Take us home", "All stop"], note: "A new speed under way, such as \"maximum warp\", takes effect at once." },
			{ name: "In a system", commands: ["Standard orbit", "Orbit Mars", "Break orbit", "Dock at Spacedock", "Leave Spacedock", "Half impulse", "Set a course for the class M planet"] },
			{ name: "Approaching", commands: ["Move closer", "Take us closer to Mars", "Approach Deep Space 9", "Investigate the anomaly", "Approach the anomaly at half impulse"], note: "The ship holds position a little short of a wormhole or a sensor contact." },
			{ name: "Wormholes", commands: ["Set a course for the Bajoran wormhole", "Go through the wormhole", "Enter the conduit"], note: "Being drawn in puts the ship on yellow alert, which you stand down yourself." },
			{ name: "Turning", commands: ["Turn to port", "Rotate 45 degrees to starboard", "Come about", "Turn to face Mars", "Point us at the anomaly"] },
			{ name: "Where we are", commands: ["Where are we?", "ETA", "How far is Romulus?", "How long to Qo'noS at warp 9?", "Nearest starbase", "What systems are nearby?", "Tell me about Andoria"] }
		]
	},
	{
		name: "Viewer and sensors",
		code: "03-2263",
		about: "The main viewer shows what is ahead of the ship wherever it is. The ship turns to bring things into view, and the sensors list what is around it.",
		features: [
			{ name: "Main viewer", commands: ["On screen", "Show viewscreen", "Off screen", "Show Mars on screen", "Show the planets on screen", "Put the wormhole on screen"] },
			{ name: "Magnify", commands: ["Magnify", "Magnify factor four", "Zoom out", "Normal view"] },
			{ name: "Sensors", commands: ["Scan", "List planets", "What planets are in the Bajor system?"], note: "A scan lists the planets, any sensor contacts, and anything a mission adds." },
			{ name: "Star chart", commands: ["Show star chart", "Close star chart", "Show viewer"], note: "Drag to move, scroll to zoom, and click a system for its planets and a Set course button for each." }
		]
	},
	{
		name: "Ship's systems",
		code: "04-0916",
		about: "Shields, weapons, alerts, damage and the crew. Damage stays until it is repaired, and losing the hull loses the ship.",
		features: [
			{ name: "Status", commands: ["Status report", "Ship status", "Tell me about the ship", "Can we go to warp?", "Can we fire?", "Run a diagnostic"], note: "A status report gives the alert condition, where the ship is and its speed, the shields, the weapons and any damage. Asking about the ship gives when it was built, how many decks it has, its maximum warp and its captain. Asking whether we can do something reports on it without doing it. A diagnostic reports on the computer itself, and needs your authorisation code." },
			{ name: "Shields and weapons", commands: ["Raise shields", "Shields down", "Weapons status", "Fire phasers", "Fire photon torpedoes at the Borg cube", "Rotate shield harmonics", "Remodulate phasers"], note: "The Shields button in the top bar raises or lowers them too. Weapons fire at the nearest vessel within range, or the one named. Some vessels adapt to the shields or the weapons as the fight goes on: rotating the harmonics or remodulating the phasers undoes it." },
			{ name: "Vessels", commands: ["Hail them", "Open hailing frequencies", "Show the vessel on screen", "Scan"], note: "Vessels come and go during missions. They show on the sensors and the main viewer, and some hail the ship as they close in. A hostile one fires on the ship, and beams aboard if the shields are down." },
			{ name: "Alerts", commands: ["Yellow alert", "Red alert", "Condition blue", "Stand down"], note: "Yellow and red alert raise the shields. The green, yellow and red pill at the top sets them too." },
			{ name: "Damage and repairs", commands: ["Damage report", "Seal deck 3", "Seal all breaches", "Send repair crews", "Divert power to structural integrity", "Structural integrity off"], note: "The shields absorb hits until their energy runs out, and recharge once the ship isn't hit for a few seconds. Hits that get through weaken the hull and wear its plating, and can breach a deck or knock out the warp drive, impulse engines, weapons, shield generator, sensors, communications or structural integrity field. Repair crews restore them once the breaches are sealed. Docking at a starbase repairs the ship faster." },
			{ name: "Crew", commands: ["Where is the captain?", "Who is on the bridge?", "Where is everyone?"], note: "The crew and decks are set up in Setup." },
			{ name: "Self-destruct", commands: ["Initiate self-destruct sequence, command authorisation …", "Cancel self-destruct, command authorisation …"] }
		]
	},
	{
		name: "Comms and missions",
		code: "05-3351",
		about: "Transmissions arrive as hails, with Incoming blinking in the top bar. Missions play out on the real ship, with orders over comms.",
		features: [
			{ name: "Hails", commands: ["On screen", "Answer", "Open a channel", "Any messages?", "Replay last message", "Clear messages"] },
			{ name: "Missions", commands: ["What missions are there?", "Show missions", "Begin mission Ion Storm", "Abort mission"], note: "The Missions button lists them, with a Begin button for each." },
			{ name: "Orders", commands: ["Options", "Orders", "What should we do?"], note: "Gives a hint for the stage of the mission under way." }
		]
	},
	{
		name: "Library",
		code: "06-8812",
		about: "The library computer answers from outside sources: the weather, the sky and the sea, your calendar, the news and Wikipedia.",
		features: [
			{ name: "Weather", commands: ["What's the weather?", "Will it rain tomorrow?", "What's the weather in Paris?"], note: "The forecast comes up on the main viewer." },
			{ name: "Sky and sea", commands: ["When is sunset?", "What phase is the moon?", "What is the UV index?", "What's the sea temperature?", "When is high tide?"] },
			{ name: "Calendar", commands: ["What's on my calendar today?", "What appointments do I have this week?"], note: "Needs your published Outlook calendar link in config.local.json." },
			{ name: "News", commands: ["What's the news?", "Read the headlines"] }
		]
	},
	{
		name: "Personal",
		code: "07-5520",
		about: "Your music, timers, the computer's memory of you, and your personal log.",
		features: [
			{ name: "Music", commands: ["Play The Prodigy", "Play The Prodigy shuffled", "Pause the music", "Resume", "Next track", "What's playing?"], note: "The Audio button shows the player, with a search box and the queue." },
			{ name: "Timers", commands: ["Set a timer for five minutes", "Remind me at six to call home", "What timers are running?", "Cancel the timer"] },
			{ name: "Memory", commands: ["Remember that my favourite drink is Earl Grey", "What is my favourite drink?", "What do you know about me?"] },
			{ name: "Personal log", commands: ["Begin personal log", "End log"], note: "Everything said in between is written down word for word." }
		]
	}
];

// the colours the section buttons take in turn, as the sidebar's do
const colours = ["lcars__button--peach", "lcars__button--lilac", "lcars__button--blue", ""];

const panel = element(".lcars__panel--help"),
		dom = {
			sections: panel.querySelector<HTMLElement>(".lcars__help-sections")!,
			code: panel.querySelector<HTMLElement>(".lcars__help-code")!,
			title: panel.querySelector<HTMLElement>(".lcars__help-title")!,
			about: panel.querySelector<HTMLElement>(".lcars__help-about")!,
			features: panel.querySelector<HTMLElement>(".lcars__help-features")!,
			feature: panel.querySelector<HTMLElement>(".lcars__help-feature")!,
			commands: panel.querySelector<HTMLElement>(".lcars__help-commands")!,
			note: panel.querySelector<HTMLElement>(".lcars__help-note")!,
			input: element<HTMLInputElement>(".lcars__input .lcars__input-text")
		};

// mark the pressed button of a group
function press(group: HTMLElement, pressed: HTMLButtonElement): void {
	group.querySelectorAll("button").forEach(button => button.setAttribute("aria-pressed", String(button === pressed)));
}

// show a feature's commands, each of which puts itself in the command box when pressed, without the wake word, ready to change or
// carry out
function showFeature(feature: Feature, button: HTMLButtonElement): void {
	press(dom.features, button);
	dom.feature.textContent = feature.name;
	dom.commands.replaceChildren(...feature.commands.map(text => {
		const item = make("li", "lcars__help-command"),
				command = make("button", "lcars__help-say", text);
		command.type = "button";
		command.title = "Put this in the command box";
		command.addEventListener("click", () => {
			dom.input.value = text.replace(/^Computer, /, "").replace(/[?…]+$/, "").trim();
			dom.input.focus();
		});
		item.append(command);
		return item;
	}));
	dom.note.textContent = feature.note ?? "";
	dom.note.hidden = !feature.note;
}

// show a section: its code, name and what it covers, with a button for each of its features, and the first one's commands
function showSection(section: Section, button: HTMLButtonElement): void {
	press(dom.sections, button);
	dom.code.textContent = section.code;
	dom.title.textContent = section.name;
	dom.about.textContent = section.about;
	dom.features.replaceChildren(...section.features.map(feature => {
		const choice = make("button", "lcars__pill lcars__pill--lilac", feature.name);
		choice.type = "button";
		choice.addEventListener("click", () => showFeature(feature, choice));
		return choice;
	}));
	showFeature(section.features[0], dom.features.querySelector("button")!);
}

// a button for each section, coloured in turn, showing the first section to begin with
dom.sections.replaceChildren(...sections.map((section, i) => {
	const button = make("button", `lcars__button ${colours[i % colours.length]}`, section.name);
	button.type = "button";
	button.addEventListener("click", () => showSection(section, button));
	return button;
}));
showSection(sections[0], dom.sections.querySelector("button")!);

register("help", panel, element<HTMLButtonElement>("[data-action=help]"));

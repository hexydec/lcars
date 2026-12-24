import type { Icon, Part } from "./api.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";

// a part's card: the card itself, and its icon, temperature, conditions and the rest
type Card = { section: HTMLElement; icon: SVGUseElement; temperature: HTMLElement; condition: HTMLElement; detail: HTMLElement };

// find a part's card on the page
function card(part: Part): Card {
	const section = element(`.lcars__weather-part[data-part=${part}]`);
	return {
		section,
		icon: section.querySelector("use")!,
		temperature: section.querySelector(".lcars__weather-temperature")!,
		condition: section.querySelector(".lcars__weather-condition")!,
		detail: section.querySelector(".lcars__weather-detail")!
	};
}

const dom = {
	weather: element(".lcars__weather"),
	place: element(".lcars__weather-place"),
	close: element<HTMLButtonElement>("[data-action=close-weather]")
};

const parts: Part[] = ["now", "today", "tomorrow"],
		cards: Record<Part, Card> = { now: card("now"), today: card("today"), tomorrow: card("tomorrow") };

// the parts still to be shown, in the order they are read
let waiting: Part[] = [];

// put a part's readings on its card
function fill({ icon, temperature, condition, detail }: Card, symbol: Icon, degrees: string, conditions: string, more: string): void {
	icon.setAttribute("href", `#lcars-weather-${symbol}`);
	temperature.textContent = degrees;
	condition.textContent = conditions;
	detail.textContent = more;
}

// bring a part's card up
function reveal(part: Part): void {
	cards[part].section.dataset.shown = "true";
}

// take the weather down
function close(): void {
	dom.weather.hidden = true;
	waiting = [];
}

// the weather over the main viewer as the computer gives it, each part hidden until it is read
on("weather", ({ readings: { place, now, today, tomorrow }, parts: read }) => {
	dom.place.textContent = `Atmospheric conditions · ${place}`;
	fill(cards.now, now.icon, `${now.temperature}°`, now.condition, `Feels like ${now.feels}° · wind ${now.wind} km/h from the ${now.from}`);
	fill(cards.today, today.icon, `${today.high}° / ${today.low}°`, today.condition, `${today.rain}% chance of rain`);
	fill(cards.tomorrow, tomorrow.icon, `${tomorrow.high}° / ${tomorrow.low}°`, tomorrow.condition, `${tomorrow.rain}% chance of rain`);
	parts.forEach(part => cards[part].section.dataset.shown = "false");
	waiting = [...read, ...parts.filter(part => !read.includes(part))];
	dom.weather.hidden = false;
});

// the next part shown as each sentence of the reply is spoken
on("saying", () => {
	const next = waiting.shift();
	if (next) {
		reveal(next);
	}
});

// and any not read shown once the reply is finished
on("replied", () => {
	waiting.forEach(reveal);
	waiting = [];
});

// taken down with the close button or Escape, or when a transmission comes on screen
dom.close.addEventListener("click", close);
document.addEventListener("keydown", event => {
	if (event.key === "Escape" && !dom.weather.hidden) {
		close();
	}
});
on("transmission", ({ from }) => {
	if (from !== null) {
		close();
	}
});

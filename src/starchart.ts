import { along, timed } from "../shared/motion.ts";
import { starChart, type Charted, type Position, type Ship, type StarChart } from "./api.ts";
import { order } from "./conversation.ts";
import { element, fitCanvas } from "./dom.ts";
import { on } from "./events.ts";
import { register } from "./panels.ts";

const dom = {
	chart: element<HTMLCanvasElement>(".lcars__chart"),
	chartLegend: element<HTMLUListElement>(".lcars__chart-legend"),
	chartInfo: element(".lcars__chart-info"),
	chartCentre: element<HTMLButtonElement>(".lcars__chart-centre")
};

// how far each power's territory reaches around its systems, in light years
const reach = 16;

// the colour of each kind of star
const starColours: Record<string, string> = { yellow: "#fff2b0", orange: "#ffc070", red: "#ff7a5c", white: "#f2f6ff", blue: "#a8c8ff" };

// the chart's drawing: hidden, loading the chart to draw once it is shown, or drawing, a frame at a time
type Drawing = { state: "hidden" } | { state: "loading" } | { state: "drawing"; frame: number };

// the pointer on the chart: up, pressed where it was last, or dragged from there, so letting go doesn't pick a system
type Drag = { state: "up" } | { state: "pressed"; x: number; y: number } | { state: "dragged"; x: number; y: number };

const ctx = dom.chart.getContext("2d")!;
let chart: StarChart | null = null;
let ship: Ship | null = null;

// when the ship's course was received, in seconds, as its times are counted from then
let received = 0;

// the view: the point in the middle, in light years, and pixels to a light year
let centre: Position = { x: 0, y: 0 };
let scale = 0;
let selected: Charted | null = null;
let drawing: Drawing = { state: "hidden" };

// the planet, station or wormhole of the selected system the computer pointed out, as in "where is Vulcan", or null for none
let marked: string | null = null;
let drag: Drag = { state: "up" };

// the chart's territories, drawn once per power at full strength and laid down faintly
const territory = document.createElement("canvas");

// a point on the chart in pixels, with north up
function toScreen(point: Position, width: number, height: number): Position {
	return { x: width / 2 + (point.x - centre.x) * scale, y: height / 2 - (point.y - centre.y) * scale };
}

function toChart(x: number, y: number, width: number, height: number): Position {
	return { x: centre.x + (x - width / 2) / scale, y: centre.y - (y - height / 2) / scale };
}

// where the ship is now, part way along its course at warp
function shipPosition(): Position | null {
	const course = ship?.course;
	if (ship && course && course.warp) {
		const done = along(timed(course, received), performance.now() / 1000);
		return { x: course.from.x + (course.target.x - course.from.x) * done, y: course.from.y + (course.target.y - course.from.y) * done };
	}
	return ship?.position ?? null;
}

// centre on the ship, with this many light years across the shorter side
function centreOnShip(width: number, height: number, across: number): void {
	centre = shipPosition() ?? { x: 0, y: 0 };
	scale = Math.min(width, height) / across;
}

// a grid line every ten light years, or every fifty when zoomed out
function grid(width: number, height: number, ratio: number): void {
	const step = scale * 10 > 30 * ratio ? 10 : 50;
	const from = toChart(0, height, width, height);
	const to = toChart(width, 0, width, height);
	ctx.strokeStyle = "rgba(153, 153, 255, 0.12)";
	ctx.lineWidth = ratio;
	ctx.beginPath();
	for (let x = Math.ceil(from.x / step) * step; x <= to.x; x += step) {
		const at = toScreen({ x, y: 0 }, width, height).x;
		ctx.moveTo(at, 0);
		ctx.lineTo(at, height);
	}
	for (let y = Math.ceil(from.y / step) * step; y <= to.y; y += step) {
		const at = toScreen({ x: 0, y }, width, height).y;
		ctx.moveTo(0, at);
		ctx.lineTo(width, at);
	}
	ctx.stroke();
}

// each power's territory: the area within reach of its systems, as one faint shape
function territories(width: number, height: number): void {
	territory.width = width;
	territory.height = height;
	const area = territory.getContext("2d")!;
	Object.entries(chart!.powers).forEach(([power, colour]) => {
		area.clearRect(0, 0, width, height);
		area.fillStyle = colour;
		chart!.systems.filter(system => system.power === power).forEach(system => {
			const at = toScreen(system, width, height);
			area.beginPath();
			area.arc(at.x, at.y, reach * scale, 0, Math.PI * 2);
			area.fill();
		});
		ctx.globalAlpha = 0.13;
		ctx.drawImage(territory, 0, 0);
		ctx.globalAlpha = 1;
	});
}

// the ship's course as a dashed line, and the ship as a chevron pointing along it, with a ring that pulses
function drawShip(width: number, height: number, ratio: number, time: number): void {
	const position = shipPosition();
	const course = ship?.course;
	if (position) {
		const at = toScreen(position, width, height);
		const heading = course && course.warp ? Math.atan2(-(course.target.y - course.from.y), course.target.x - course.from.x) : -Math.PI / 2;
		if (course && course.warp) {
			const target = toScreen(course.target, width, height);
			ctx.strokeStyle = "#ff9900";
			ctx.lineWidth = 2 * ratio;
			ctx.setLineDash([8 * ratio, 6 * ratio]);
			ctx.beginPath();
			ctx.moveTo(at.x, at.y);
			ctx.lineTo(target.x, target.y);
			ctx.stroke();
			ctx.setLineDash([]);
		}
		ctx.strokeStyle = `rgba(255, 153, 0, ${0.6 - (time % 1.5) / 2.5})`;
		ctx.lineWidth = 2 * ratio;
		ctx.beginPath();
		ctx.arc(at.x, at.y, (6 + (time % 1.5) * 10) * ratio, 0, Math.PI * 2);
		ctx.stroke();
		ctx.save();
		ctx.translate(at.x, at.y);
		ctx.rotate(heading);
		ctx.fillStyle = "#ff9900";
		ctx.beginPath();
		ctx.moveTo(9 * ratio, 0);
		ctx.lineTo(-6 * ratio, -6 * ratio);
		ctx.lineTo(-2 * ratio, 0);
		ctx.lineTo(-6 * ratio, 6 * ratio);
		ctx.closePath();
		ctx.fill();
		ctx.restore();
	}
}

// the systems as stars, starbases boxed and wormholes ringed, with names where there is room for them, the ship's own system and destination first
function drawSystems(width: number, height: number, ratio: number): void {
	const placed: { x: number; y: number; w: number; h: number }[] = [];
	const first = [ship?.system, ship?.course?.system, selected?.name];
	const order = [...chart!.systems].sort((a, b) => Number(first.includes(b.name)) - Number(first.includes(a.name)));
	ctx.font = `${12 * ratio}px antonio, sans-serif`;
	ctx.textBaseline = "middle";
	order.forEach(system => {
		const at = toScreen(system, width, height);
		const r = (system === selected ? 4.5 : 3) * ratio;
		ctx.fillStyle = starColours[system.star] ?? "#fff";
		ctx.beginPath();
		ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
		ctx.fill();
		if (system.starbase) {
			ctx.strokeStyle = "#99ccff";
			ctx.lineWidth = 1.5 * ratio;
			ctx.strokeRect(at.x - r * 2, at.y - r * 2, r * 4, r * 4);
		}
		if (system.wormholes.length) {
			ctx.strokeStyle = "#cc99ff";
			ctx.lineWidth = 1.5 * ratio;
			ctx.setLineDash([3 * ratio, 3 * ratio]);
			ctx.beginPath();
			ctx.arc(at.x, at.y, r * 2.6, 0, Math.PI * 2);
			ctx.stroke();
			ctx.setLineDash([]);
		}
		if (system === selected) {
			ctx.strokeStyle = "#ff9900";
			ctx.lineWidth = 1.5 * ratio;
			ctx.beginPath();
			ctx.arc(at.x, at.y, r * 3.2, 0, Math.PI * 2);
			ctx.stroke();
		}

		// the name to the right, unless it would cover another
		const label = { x: at.x + r * 2.6, y: at.y - 8 * ratio, w: ctx.measureText(system.name).width, h: 16 * ratio };
		const clear = placed.every(other => label.x > other.x + other.w || label.x + label.w < other.x || label.y > other.y + other.h || label.y + label.h < other.y);
		if (clear) {
			placed.push(label);
			ctx.fillStyle = chart!.powers[system.power] ?? "#ccc";
			ctx.fillText(system.name, label.x, at.y);
		}
	});
}

// a bar showing how far ten, fifty or a hundred light years is
function drawScale(width: number, height: number, ratio: number): void {
	const span = [10, 50, 100].find(amount => amount * scale >= 60 * ratio) ?? 100;
	const x = width - 20 * ratio - span * scale;
	const y = height - 20 * ratio;
	ctx.strokeStyle = "#ffcc99";
	ctx.fillStyle = "#ffcc99";
	ctx.lineWidth = 2 * ratio;
	ctx.beginPath();
	ctx.moveTo(x, y - 5 * ratio);
	ctx.lineTo(x, y);
	ctx.lineTo(x + span * scale, y);
	ctx.lineTo(x + span * scale, y - 5 * ratio);
	ctx.stroke();
	ctx.textAlign = "right";
	ctx.textBaseline = "bottom";
	ctx.fillText(`${span} light years`, x + span * scale, y - 8 * ratio);
	ctx.textAlign = "left";
}

function render(now: number): void {
	const { width, height, ratio } = fitCanvas(dom.chart);

	// the first frame centres on the ship, or on the system the computer pointed out as the chart opened
	if (!scale && width && height) {
		centreOnShip(width, height, 120);
		centre = selected ? { x: selected.x, y: selected.y } : centre;
	}
	ctx.fillStyle = "#000";
	ctx.fillRect(0, 0, width, height);
	grid(width, height, ratio);
	territories(width, height);
	drawSystems(width, height, ratio);
	drawShip(width, height, ratio, now / 1000);
	drawScale(width, height, ratio);
	draw({ state: "drawing", frame: requestAnimationFrame(render) });
}

// the one place the drawing changes, the frame waiting cancelled as it stops
function draw(next: Drawing): void {
	if (drawing.state === "drawing") {
		cancelAnimationFrame(drawing.frame);
	}
	drawing = next;
}

// a button giving an order, such as setting a course
function orderButton(label: string, command: string): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "lcars__pill lcars__pill--small";
	button.textContent = label;
	button.addEventListener("click", () => order(command));
	return button;
}

// the selected system's details: its power, distance from the ship and description, with a course to set for the system
// or for each of its planets, stations and wormholes, and the one the computer pointed out marked
function showInfo(system: Charted | null, place: string | null = null): void {
	selected = system;
	marked = place;
	dom.chartInfo.hidden = system === null;
	if (system) {
		const position = shipPosition();
		const away = position ? Math.round(Math.hypot(system.x - position.x, system.y - position.y) * 10) / 10 : null;
		const heading = document.createElement("h2");
		const detail = document.createElement("p");
		const places = document.createElement("ul");
		heading.textContent = system.name;
		detail.textContent = `${system.power}${away === null || away < 0.05 ? "" : ` · ${away} light years`}. ${system.description}`;
		places.className = "lcars__chart-places";
		places.replaceChildren(...[
			...system.planets.map(planet => [planet.description, planet.name, planet.name]),
			...system.stations.map(station => [station, station, station]),
			...system.wormholes.map(wormhole => [`The ${wormhole.name}, leading to ${wormhole.to}`, `the ${wormhole.name}`, wormhole.name])
		].map(([description, name, key]) => {
			const item = document.createElement("li");
			const label = document.createElement("span");
			item.classList.toggle("lcars__chart-place--marked", key === place);
			label.textContent = description;
			item.append(label, orderButton("Set course", `Set course for ${name}`));
			return item;
		}));
		dom.chartInfo.replaceChildren(heading, detail, orderButton("Set course for the system", `Set course for the ${system.name} system`), places);
	}
}

// the system nearest a click, if one is close enough
function systemAt(x: number, y: number): Charted | null {
	const ratio = window.devicePixelRatio || 1;
	const point = toChart(x * ratio, y * ratio, dom.chart.width, dom.chart.height);
	const closest = [...chart?.systems ?? []].sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];
	return closest && Math.hypot(closest.x - point.x, closest.y - point.y) * scale < 14 * ratio ? closest : null;
}

// the chart, loading it the first time it is wanted
function loaded(): Promise<StarChart> {
	return chart ? Promise.resolve(chart) : starChart().then(next => chart ??= next);
}

// show the chart, loading it the first time, drawing only while it is visible, so one hidden while it loads is not drawn
export function showChart(visible: boolean): void {
	if (visible) {
		draw({ state: "loading" });
		loaded().then(shown => {
			if (drawing.state === "loading") {
				dom.chartLegend.replaceChildren(...Object.entries(shown.powers).map(([power, colour]) => {
					const item = document.createElement("li");
					item.textContent = power;
					item.style.setProperty("--colour", colour);
					return item;
				}));
				draw({ state: "drawing", frame: requestAnimationFrame(render) });
			}
		});
	} else {
		draw({ state: "hidden" });
	}
}

// whether a point on the chart is within its view
function inView(point: Position): boolean {
	const at = toScreen(point, dom.chart.width, dom.chart.height);
	return at.x >= 0 && at.x <= dom.chart.width && at.y >= 0 && at.y <= dom.chart.height;
}

// follow the ship as the computer core sends it, centring on it when it leaves the view, as through a wormhole, unless the chart was
// moved away from it
export function updateChart(next: Ship): void {
	const before = shipPosition();
	ship = next;
	received = performance.now() / 1000;
	const after = shipPosition()!;
	if (scale && before && inView(before) && !inView(after)) {
		centre = after;
	}
}

// load the chart again when the ship finds somewhere it hid, keeping the system shown
on("chart", () => {
	if (chart) {
		starChart().then(next => {
			chart = next;
			showInfo(next.systems.find(system => system.name === selected?.name) ?? null, marked);
		});
	}
});

// the system the computer points out on the chart, as in "where is Vulcan": selected, with the place in it marked, in the middle
on("panel", ({ focus }) => {
	if (focus && "system" in focus) {
		loaded().then(next => {
			const system = next.systems.find(item => item.name === focus.system) ?? null;
			showInfo(system, focus.place);
			centre = system ? { x: system.x, y: system.y } : centre;
		});
	}
});

// drag to move around, scroll to zoom in and out where the pointer is, and click a system for its details
dom.chart.addEventListener("pointerdown", event => {
	drag = { state: "pressed", x: event.clientX, y: event.clientY };
	dom.chart.setPointerCapture(event.pointerId);
});

dom.chart.addEventListener("pointermove", event => {
	if (drag.state !== "up") {
		const ratio = window.devicePixelRatio || 1,
				dx = event.clientX - drag.x,
				dy = event.clientY - drag.y;
		centre = { x: centre.x - dx * ratio / scale, y: centre.y + dy * ratio / scale };
		drag = { state: drag.state === "dragged" || Math.hypot(dx, dy) > 3 ? "dragged" : "pressed", x: event.clientX, y: event.clientY };
	}
});

dom.chart.addEventListener("pointerup", event => {
	if (drag.state === "pressed") {
		const box = dom.chart.getBoundingClientRect();
		showInfo(systemAt(event.clientX - box.left, event.clientY - box.top));
	}
	drag = { state: "up" };
});

// a pointer taken away, as by the browser scrolling, lets go without picking a system
dom.chart.addEventListener("pointercancel", () => drag = { state: "up" });
dom.chart.addEventListener("lostpointercapture", () => drag = { state: "up" });

dom.chart.addEventListener("wheel", event => {
	event.preventDefault();
	const ratio = window.devicePixelRatio || 1;
	const box = dom.chart.getBoundingClientRect();
	const x = (event.clientX - box.left) * ratio;
	const y = (event.clientY - box.top) * ratio;
	const before = toChart(x, y, dom.chart.width, dom.chart.height);
	scale = Math.min(80 * ratio, Math.max(0.5 * ratio, scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2)));
	const after = toChart(x, y, dom.chart.width, dom.chart.height);
	centre = { x: centre.x + before.x - after.x, y: centre.y + before.y - after.y };
}, { passive: false });

// centre on the ship, close enough to see the systems around it
dom.chartCentre.addEventListener("click", () => centreOnShip(dom.chart.width, dom.chart.height, 60));

register("chart", element(".lcars__panel--chart"), element<HTMLButtonElement>("[data-action=chart]"), showChart);

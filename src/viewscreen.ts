import { shortest } from "../shared/motion.ts";
import type { Ship } from "./api.ts";
import { anomaly, beacon, conduit, looks, planet, star, stars, walls, wormhole, type View } from "./bodies.ts";
import { element, fitCanvas } from "./dom.ts";
import { on } from "./events.ts";
import { follow, frame as flight, paces, setPhenomena, setVessels, type Sight } from "./flight.ts";
import { register } from "./panels.ts";
import { engulfed, phenomenon } from "./phenomena.ts";
import { focuses, scenes } from "./scenery.ts";
import { bay, station } from "./stations.ts";
import { vessel } from "./vessels.ts";

// the main viewer: the ship's view as navigation has it fly through the system it is in, over a field of stars that stream past at
// the ship's speed and sweep across as it turns, with a mission's scene over it

// a layer of a mission's scene: its name, what follows its colon, when it appeared, and when it began to fade out once the scene
// no longer has it
type Layer = { name: string; arg: string | undefined; born: number; gone: number | null };

// the transmission on the viewer: none, one coming in over any message being recorded, a message being recorded, or one just ended
type Transmission =
	| { state: "hidden" }
	| { state: "incoming"; from: string; recording: string | null }
	| { state: "recording"; to: string }
	| { state: "ended"; label: string; who: string };

const dom = {
	viewer: element(".lcars__viewer"),
	screen: element<HTMLCanvasElement>(".lcars__screen"),
	zoom: element(".lcars__viewer-zoom"),
	transmission: element(".lcars__transmission"),
	label: element(".lcars__transmission-label"),
	from: element(".lcars__transmission-from")
};

// how long a layer takes to fade in or out, and the view to come up from black as the viewer opens, in seconds
const fade = 1.5;
const openFor = 0.5;

// how far the view shakes at most as the ship is drawn into a wormhole's mouth, as a share of the smaller side, between a shielded
// hit's and an unshielded one's
const drawnShake = 0.012;

// how far across the view a turn of one radian sweeps the stars, as a share of the smaller side
const focal = 1;

// how long the viewer says a transmission has ended before it goes back to the view, in seconds
const endedFor = 2;

// the share of the stars still seen streaming past at warp, the rest fading out as the ship reaches warp speed
const warpStars = 0.35;

const ctx = dom.screen.getContext("2d")!;
let layers: Layer[] = [];
let open = false;
let shown: Ship | null = null;
let received = 0;
let scene: string | null = null;
let opened = 0;
let zoom = 1;
let magnify = 1;
let speed = 0;
let last = 0;
let looked = 0;
let frame = 0;
let hitAt = -10;
let hitShielded = false;
let transmission: Transmission = { state: "hidden" };
let ending = 0;

// bring each of a field's items nearer at the ship's speed, as the stars stream past, putting each one the ship passes far off again
function onwards<T extends { z: number }>(items: T[], dt: number, passed: (item: T) => void = () => {}): void {
	items.forEach(item => {
		item.z -= speed * dt * 0.5;
		if (item.z <= 0.02) {
			item.z += 1;
			passed(item);
		}
	});
}

// the stars streaming past at the ship's speed, each a streak as long as its speed makes it, so points still at rest stretch out as
// the ship goes to warp and shrink back as it drops out, sweeping sideways as the ship turns and wrapping round from one side to the other
function drawStars(width: number, height: number, size: number, dt: number, turned: number): void {
	const scale = size * 0.5 * zoom;
	onwards(stars, dt, item => {
		item.x = Math.random() * 4 - 2;
		item.y = Math.random() * 4 - 2;
	});
	const seen = stars.length * (1 - (1 - warpStars) * Math.min(1, speed / paces.light));
	ctx.strokeStyle = "rgb(220, 232, 255)";
	ctx.lineCap = "round";
	stars.forEach((item, index) => {
		item.x = ((item.x + turned * focal * 2 * item.z + 2) % 4 + 4) % 4 - 2;
		if (index < seen) {
			const near = 1 - item.z;
			const x = width / 2 + item.x / item.z * scale;
			const y = height / 2 + item.y / item.z * scale;
			const tail = item.z + speed * 0.05 + 0.0005;
			ctx.globalAlpha = Math.min(1, 0.2 + near * 1.1) * Math.min(1, seen - index);
			ctx.lineWidth = 0.6 + near * 1.8;
			ctx.beginPath();
			ctx.moveTo(width / 2 + item.x / tail * scale, height / 2 + item.y / tail * scale);
			ctx.lineTo(x, y);
			ctx.stroke();
		}
	});
	ctx.globalAlpha = 1;
	ctx.lineCap = "butt";
}

// a star, planet, station, docking bay, wormhole by its look, sensor contact, warning beacon, vessel or phenomenon of the system as the
// ship sees it
function sighted(view: View, sight: Sight): void {
	const { pose, size } = { pose: sight.pose, size: view.size };
	if (sight.kind === "star") {
		star(view, sight.look, pose);
	} else if (sight.kind === "planet") {
		planet(view, pose.x * size, pose.y * size, pose.r * size, looks[sight.look] ?? looks.M);
	} else if (sight.kind === "wormhole" && sight.look === "anomaly") {
		anomaly(view, pose);
	} else if (sight.kind === "wormhole") {
		wormhole(view, pose);
	} else if (sight.kind === "contact") {
		anomaly(view, pose);
	} else if (sight.kind === "beacon") {
		beacon(view, pose);
	} else if (sight.kind === "vessel" && sight.combat) {
		vessel(view, sight.look, pose, sight.combat);
	} else if (sight.kind === "phenomenon") {
		phenomenon(view, sight.look, pose);
	} else if (sight.bay) {
		bay(view, sight.bay);
	} else {
		station(view, sight.look, pose);
	}
}

// draw a frame: shake from a hit or from being drawn into a wormhole, the stars, then magnified, the ship's view of the system and a mission's scene over it, each of
// its layers fading in as it appears and out as it goes; then a hit's flash, the flash of the jump to warp, and the view coming up
// from black as it opens; magnifying centres on what the scene adds, or else on where the ship is going
function render(now: number): void {
	const time = now / 1000;
	const dt = Math.min(0.1, time - last);
	const { width, height } = fitCanvas(dom.screen);
	const size = Math.min(width, height);
	const ship = flight(time);
	const turned = shortest(ship.yaw - looked);
	const hitAge = time - hitAt;
	layers = layers.filter(layer => layer.gone === null || time - layer.gone < fade);
	const focus = layers.filter(layer => layer.gone === null).map(layer => focuses[layer.name]).find(Boolean) ?? ship.focus;
	const view: View = { ctx, size, time, since: 0, hit: hitAge };
	last = time;
	looked = ship.yaw;
	speed = ship.conduit !== null && ship.pace > speed ? ship.pace : speed + (ship.pace - speed) * Math.min(1, dt * (ship.pace > 0.5 ? 6 : 1.5));
	zoom += (magnify - zoom) * Math.min(1, dt * 4);
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = "#000";
	ctx.fillRect(0, 0, width, height);
	if (hitAge < 0.6 || ship.shake > 0) {
		const shake = Math.max(hitAge < 0.6 ? (1 - hitAge / 0.6) * size * (hitShielded ? 0.008 : 0.02) : 0, ship.shake * size * drawnShake);
		ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
	}
	drawStars(width, height, size, dt, turned);
	onwards(walls, dt);
	ctx.save();
	ctx.translate(width / 2, height / 2);
	ctx.scale(zoom, zoom);
	ctx.translate(-focus.x * size * Math.min(1, zoom - 1), -focus.y * size * Math.min(1, zoom - 1));

	// the ship's view: the system, from the furthest to the nearest, with a phenomenon fading from afar as the ship passes inside it, and
	// it all around the ship instead, then the walls of a conduit around it, with the system showing through the opening at its end
	ship.sights.forEach(sight => {
		ctx.save();
		ctx.globalAlpha = sight.kind === "phenomenon" ? 1 - (ship.immersion?.amount ?? 0) : 1;
		sighted(view, sight);
		ctx.restore();
	});
	if (ship.immersion) {
		ctx.save();
		ctx.globalAlpha = ship.immersion.amount;
		engulfed(view, ship.immersion.look);
		ctx.restore();
	}
	if (ship.conduit !== null) {
		ctx.save();
		conduit(view, walls, ship.conduit);
		ctx.restore();
	}

	// a mission's scene
	layers.forEach(layer => {
		ctx.save();
		ctx.globalAlpha = layer.gone === null ? Math.min(1, (time - layer.born) / fade) : Math.max(0, 1 - (time - layer.gone) / fade);
		scenes[layer.name]?.({ ...view, since: time - layer.born }, layer.arg);
		ctx.restore();
	});
	ctx.restore();

	// a hit: the shields shimmer blue, or the hull takes it in a burst of fire
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	if (hitAge < 0.6) {
		const flare = 1 - hitAge / 0.6;
		if (hitShielded) {
			const bubble = ctx.createRadialGradient(width / 2, height / 2, size * 0.25, width / 2, height / 2, Math.max(width, height) * 0.7);
			bubble.addColorStop(0, "rgba(120, 180, 255, 0)");
			bubble.addColorStop(1, `rgba(140, 200, 255, ${0.55 * flare})`);
			ctx.fillStyle = bubble;
		} else {
			ctx.fillStyle = `rgba(255, 120, 50, ${0.4 * flare})`;
		}
		ctx.fillRect(0, 0, width, height);
	}
	ctx.fillStyle = `rgba(225, 235, 255, ${0.6 * ship.flash})`;
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0, 1 - (time - opened) / openFor)})`;
	ctx.fillRect(0, 0, width, height);
	frame = requestAnimationFrame(render);
}

// the layers of a mission's scene, such as "beacon"
function parse(text: string): { name: string; arg: string | undefined }[] {
	return text.split("+").map(layer => {
		const [name, arg] = layer.split(":");
		return { name, arg };
	});
}

// move to a mission's scene, or to none: layers it keeps stay as they are, those it drops fade out and new ones fade in; a viewer
// just opening shows the scene at once, coming up from black
function change(next: string | null, time: number, running: boolean): void {
	const wanted = next ? parse(next) : [];
	const same = (layer: Layer, other: { name: string; arg: string | undefined }) => layer.name === other.name && layer.arg === other.arg;
	const present = running ? layers.filter(layer => layer.gone === null) : [];
	layers = [
		...running ? layers.filter(layer => layer.gone !== null) : [],
		...present.filter(layer => !wanted.some(other => same(layer, other))).map(layer => ({ ...layer, gone: time })),
		...wanted.map(other => present.find(layer => same(layer, other)) ?? { ...other, born: running ? time : time - fade, gone: null })
	];
	if (!running) {
		opened = time;
	}
}

// show the viewer filling the main panel, or hide it, running the animation only while it is visible, with the ship's view put
// straight where it should be as it opens
function refresh(): void {
	const ship = shown;
	const now = performance.now() / 1000;
	dom.viewer.hidden = !open || ship === null;
	if (ship && open) {
		if (ship.screen.scene !== scene || !frame) {
			scene = ship.screen.scene;
			change(scene, now, frame !== 0);
		}
		magnify = ship.screen.magnify;
		dom.zoom.textContent = ship.screen.magnify === 1 ? "" : `Magnification ×${ship.screen.magnify}`;
		if (!frame) {
			follow(ship, received, false);
			last = now;
			frame = requestAnimationFrame(render);
		}
	} else {
		cancelAnimationFrame(frame);
		frame = 0;
	}
}

// follow the ship as the computer core sends it
export function viewShip(next: Ship): void {
	shown = next;
	received = performance.now() / 1000;
	follow(next, received, frame !== 0);
	refresh();
}

// the ship is hit: shake the viewer, with a shimmer when the shields take it
export function hit(shielded: boolean): void {
	hitAt = performance.now() / 1000;
	hitShielded = shielded;
}

// the vessels and phenomena in space, as the computer core sends them
on("vessels", ({ vessels }) => setVessels(vessels, performance.now() / 1000));
on("phenomena", ({ phenomena }) => setPhenomena(phenomena, performance.now() / 1000));

// the one place the transmission changes: the Starfleet emblem with its label and who it is from or to, an ended one dimmed for a moment
function showTransmission(next: Transmission): void {
	clearTimeout(ending);
	transmission = next;
	dom.transmission.hidden = next.state === "hidden";
	dom.transmission.classList.toggle("lcars__transmission--ended", next.state === "ended");
	if (next.state === "incoming") {
		dom.label.textContent = "Incoming transmission";
		dom.from.textContent = next.from;
	} else if (next.state === "recording") {
		dom.label.textContent = "Recording transmission";
		dom.from.textContent = `To ${next.to}`;
	} else if (next.state === "ended") {
		dom.label.textContent = next.label;
		dom.from.textContent = next.who;
		ending = window.setTimeout(() => showTransmission({ state: "hidden" }), endedFor * 1000);
	}
}

// a transmission shows while it plays, over any message being recorded, which shows again after it, or else that it ended
on("transmission", ({ from }) => {
	if (from !== null) {
		showTransmission({ state: "incoming", from, recording: transmission.state === "recording" ? transmission.to : transmission.state === "incoming" ? transmission.recording : null });
	} else if (transmission.state === "incoming" && transmission.recording !== null) {
		showTransmission({ state: "recording", to: transmission.recording });
	} else if (transmission.state === "incoming") {
		showTransmission({ state: "ended", label: "Transmission ended", who: transmission.from });
	}
});

// a message being recorded shows with who it is to, under any transmission playing, then that it was sent, or goes when dropped
on("recording", ({ to, sent }) => {
	if (transmission.state === "incoming") {
		showTransmission({ ...transmission, recording: to });
	} else if (to !== null) {
		showTransmission({ state: "recording", to });
	} else if (transmission.state === "recording" && sent) {
		showTransmission({ state: "ended", label: "Transmission sent", who: `To ${transmission.to}` });
	} else if (transmission.state === "recording") {
		showTransmission({ state: "hidden" });
	}
});

// the viewer fills the main panel in place of the others
register("viewscreen", null, element<HTMLButtonElement>("[data-action=viewscreen]"), visible => {
	open = visible;
	refresh();
});

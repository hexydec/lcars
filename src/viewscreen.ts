import { shortest } from "../shared/motion.ts";
import type { Ship } from "./api.ts";
import { looks, planet, star, stars, station, type View } from "./bodies.ts";
import { element } from "./dom.ts";
import { follow, frame as flight, type Sight } from "./flight.ts";
import { register } from "./panels.ts";
import { focuses, scenes } from "./scenery.ts";

// the main viewer: the ship's own view as it flies through the system it is in, or a mission's scene, over a field of stars
// that stream past at the ship's speed and sweep across as it turns

// a layer of a mission's scene: its name, what follows its colon, such as the planet class in "orbit:K", when it appeared, and
// when it began to fade out once the scene no longer has it
type Layer = { name: string; arg: string | undefined; born: number; gone: number | null };

const dom = {
	viewer: element(".lcars__viewer"),
	screen: element<HTMLCanvasElement>(".lcars__screen"),
	zoom: element(".lcars__viewer-zoom")
};

// how long a layer or the ship's view takes to fade in or out, and the view to come up from black as the viewer opens, in seconds
const fade = 1.5;
const openFor = 0.5;

// how far across the view a turn of one radian sweeps the stars, as a share of the smaller side
const focal = 1;

const ctx = dom.screen.getContext("2d")!;
let layers: Layer[] = [];
let open = false;
let shown: Ship | null = null;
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

// whether the ship's own view is shown rather than a mission's scene, and since when
let own = true;
let ownSince = -10;

// the stars streaming past at the ship's speed, each a streak as long as its speed makes it, so points still at rest stretch out as
// the ship goes to warp and shrink back as it drops out, sweeping sideways as the ship turns and wrapping round from one side to the other
function drawStars(width: number, height: number, size: number, dt: number, turned: number): void {
	const scale = size * 0.5 * zoom;
	ctx.strokeStyle = "rgb(220, 232, 255)";
	ctx.lineCap = "round";
	stars.forEach(item => {
		item.z -= speed * dt * 0.5;
		item.x = ((item.x + turned * focal * 2 * item.z + 2) % 4 + 4) % 4 - 2;
		if (item.z <= 0.02) {
			item.z += 1;
			item.x = Math.random() * 4 - 2;
			item.y = Math.random() * 4 - 2;
		}
		const near = 1 - item.z;
		const x = width / 2 + item.x / item.z * scale;
		const y = height / 2 + item.y / item.z * scale;
		const tail = item.z + speed * 0.05 + 0.0005;
		ctx.globalAlpha = Math.min(1, 0.2 + near * 1.1);
		ctx.lineWidth = 0.6 + near * 1.8;
		ctx.beginPath();
		ctx.moveTo(width / 2 + item.x / tail * scale, height / 2 + item.y / tail * scale);
		ctx.lineTo(x, y);
		ctx.stroke();
	});
	ctx.globalAlpha = 1;
	ctx.lineCap = "butt";
}

// a star, planet or station of the system as the ship sees it
function sighted(view: View, sight: Sight): void {
	const { pose, size } = { pose: sight.pose, size: view.size };
	if (sight.kind === "star") {
		star(view, sight.look, pose);
	} else if (sight.kind === "planet") {
		planet(view, pose.x * size, pose.y * size, pose.r * size, looks[sight.look] ?? looks.M);
	} else {
		station(view, pose);
	}
}

// draw a frame: shake from a hit, the stars, then magnified, the ship's view of the system or a mission's scene, each fading in as
// it appears and out as it goes; then a hit's flash, the flash of the jump to warp, and the view coming up from black as it opens
function render(now: number): void {
	const time = now / 1000;
	const dt = Math.min(0.1, time - last);
	const ratio = window.devicePixelRatio || 1;
	const width = Math.round(dom.screen.clientWidth * ratio);
	const height = Math.round(dom.screen.clientHeight * ratio);
	const size = Math.min(width, height);
	const ship = flight(time);
	const turned = shortest(ship.yaw - looked);
	const hitAge = time - hitAt;
	layers = layers.filter(layer => layer.gone === null || time - layer.gone < fade);
	const names = layers.filter(layer => layer.gone === null).map(layer => layer.name);
	const shownFor = own ? Math.min(1, (time - ownSince) / fade) : Math.max(0, 1 - (time - ownSince) / fade);
	const pace = own ? ship.pace : names.includes("warp") ? 1.6 : 0;
	const focus = own ? ship.focus : names.map(name => focuses[name]).find(Boolean) ?? { x: 0, y: 0 };
	const view: View = { ctx, size, time, since: 0, hit: hitAge };
	last = time;
	looked = ship.yaw;
	if (dom.screen.width !== width || dom.screen.height !== height) {
		dom.screen.width = width;
		dom.screen.height = height;
	}
	speed += (pace - speed) * Math.min(1, dt * (pace > 0.5 ? 6 : 1.5));
	zoom += (magnify - zoom) * Math.min(1, dt * 4);
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = "#000";
	ctx.fillRect(0, 0, width, height);
	if (hitAge < 0.6) {
		const shake = (1 - hitAge / 0.6) * size * (hitShielded ? 0.008 : 0.02);
		ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
	}
	if (own || names.includes("stars") || names.includes("warp")) {
		drawStars(width, height, size, dt, own ? turned : 0);
	}
	ctx.save();
	ctx.translate(width / 2, height / 2);
	ctx.scale(zoom, zoom);
	ctx.translate(-focus.x * size * Math.min(1, zoom - 1), -focus.y * size * Math.min(1, zoom - 1));

	// the ship's view of the system, from the furthest to the nearest
	ship.sights.forEach(sight => {
		ctx.save();
		ctx.globalAlpha = shownFor;
		sighted(view, sight);
		ctx.restore();
	});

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
	ctx.fillStyle = `rgba(225, 235, 255, ${own ? 0.6 * ship.flash : 0})`;
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0, 1 - (time - opened) / openFor)})`;
	ctx.fillRect(0, 0, width, height);
	frame = requestAnimationFrame(render);
}

// the layers of a mission's scene, such as "stars+sun:yellow+orbit:K"
function parse(text: string): { name: string; arg: string | undefined }[] {
	return text.split("+").map(layer => {
		const [name, arg] = layer.split(":");
		return { name, arg };
	});
}

// move to a mission's scene, or back to the ship's own view: layers it keeps stay as they are, those it drops fade out and new ones
// fade in; a viewer just opening shows the scene at once, coming up from black
function change(next: string | null, time: number, running: boolean): void {
	const wanted = next ? parse(next) : [];
	const same = (layer: Layer, other: { name: string; arg: string | undefined }) => layer.name === other.name && layer.arg === other.arg;
	const present = running ? layers.filter(layer => layer.gone === null) : [];
	layers = [
		...running ? layers.filter(layer => layer.gone !== null) : [],
		...present.filter(layer => !wanted.some(other => same(layer, other))).map(layer => ({ ...layer, gone: time })),
		...wanted.map(other => present.find(layer => same(layer, other)) ?? { ...other, born: running ? time : time - fade, gone: null })
	];
	if ((next === null) !== own || !running) {
		own = next === null;
		ownSince = running ? time : time - fade;
	}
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
			follow(ship, now, false);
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
	follow(next, performance.now() / 1000, frame !== 0);
	refresh();
}

// the ship is hit: shake the viewer, with a shimmer when the shields take it
export function hit(shielded: boolean): void {
	hitAt = performance.now() / 1000;
	hitShielded = shielded;
}

// the viewer fills the main panel in place of the others
register("viewscreen", null, element<HTMLButtonElement>("[data-action=viewscreen]"), visible => {
	open = visible;
	refresh();
});

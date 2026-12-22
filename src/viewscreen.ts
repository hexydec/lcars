import type { Screen } from "./api.ts";
import { dom } from "./ui.ts";

// a frame of the viewer as a layer draws it, measured against the smaller side, with the origin at the centre
type View = {
	ctx: CanvasRenderingContext2D;
	size: number;

	// seconds since the page loaded, and since the scene changed
	time: number;
	since: number;
};

type Star = { x: number; y: number; z: number };

// a point on a sphere's surface, with a size for features such as continents
type Spot = { lon: number; lat: number; radius: number };

// a repeatable sequence of random numbers, so the planets and the cube look the same each time
function seeded(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const random = seeded(47391);
const stars: Star[] = Array.from({ length: 900 }, () => ({ x: random() * 4 - 2, y: random() * 4 - 2, z: random() }));

// continents and clouds in clusters, and the lights of an assimilated world
const continents: Spot[] = Array.from({ length: 7 }, () => ({ lon: random() * Math.PI * 2, lat: (random() - 0.5) * 2.2 })).flatMap(centre =>
	Array.from({ length: 16 }, () => ({ lon: centre.lon + (random() - 0.5) * 0.8, lat: centre.lat + (random() - 0.5) * 0.5, radius: 0.05 + random() * 0.1 }))
);
const clouds: Spot[] = Array.from({ length: 50 }, () => ({ lon: random() * Math.PI * 2, lat: (random() - 0.5) * 2.6, radius: 0.03 + random() * 0.06 }));
const lights: Spot[] = Array.from({ length: 420 }, () => ({ lon: random() * Math.PI * 2, lat: Math.asin(random() * 2 - 1) * 0.95, radius: random() }));

// the lights on each face of the cube, as positions across the face
const panels: { u: number; v: number; phase: number }[] = Array.from({ length: 30 }, () => ({ u: random(), v: random(), phase: random() * 10 }));

const ctx = dom.screen.getContext("2d")!;
let layers: string[] = [];
let scene = "";
let changed = 0;
let zoom = 1;
let magnify = 1;
let speed = 0.015;
let last = 0;
let frame = 0;
let hitAt = -10;
let hitShielded = false;

// a sphere's surface point seen from the front as it turns, with how squarely it faces the viewer
function onSphere(spot: Spot, turn: number): { x: number; y: number; facing: number } {
	const angle = spot.lon - turn;
	return { x: Math.sin(angle) * Math.cos(spot.lat), y: -Math.sin(spot.lat), facing: Math.cos(angle) * Math.cos(spot.lat) };
}

// features on a sphere's visible side, squashed towards its edge
function spots(view: View, items: Spot[], x: number, y: number, r: number, turn: number, colour: string, stretch: number = 1): void {
	view.ctx.fillStyle = colour;
	items.forEach(spot => {
		const point = onSphere(spot, turn);
		if (point.facing > 0) {
			view.ctx.beginPath();
			view.ctx.ellipse(x + point.x * r, y + point.y * r, spot.radius * r * Math.max(0.08, point.facing) * stretch, spot.radius * r * Math.max(0.3, Math.cos(spot.lat)), 0, 0, Math.PI * 2);
			view.ctx.fill();
		}
	});
}

// a planet lit from the upper left: oceans, land and cloud, or the grey grid and green lights of an assimilated world
function planet(view: View, x: number, y: number, r: number, assimilated: boolean): void {
	const { ctx, time } = view;
	const turn = time * 0.03;

	// the surface, clipped to the disc
	ctx.save();
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.clip();
	const ocean = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
	ocean.addColorStop(0, assimilated ? "#5b605a" : "#3c78c0");
	ocean.addColorStop(1, assimilated ? "#1a1d1a" : "#0d2a55");
	ctx.fillStyle = ocean;
	ctx.fillRect(x - r, y - r, r * 2, r * 2);
	spots(view, continents, x, y, r, turn, assimilated ? "rgba(30, 34, 30, 0.8)" : "rgba(98, 140, 70, 0.95)");

	// an assimilated world's surface grid: lines of latitude, then meridians as they turn
	if (assimilated) {
		ctx.strokeStyle = "rgba(90, 255, 130, 0.22)";
		ctx.lineWidth = Math.max(1, r * 0.006);
		for (let lat = -75; lat <= 75; lat += 15) {
			const rad = lat * Math.PI / 180;
			ctx.beginPath();
			ctx.moveTo(x - Math.cos(rad) * r, y - Math.sin(rad) * r);
			ctx.lineTo(x + Math.cos(rad) * r, y - Math.sin(rad) * r);
			ctx.stroke();
		}
		for (let lon = 0; lon < 360; lon += 15) {
			const angle = lon * Math.PI / 180 - turn;
			if (Math.cos(angle) > 0) {
				ctx.beginPath();
				ctx.ellipse(x, y, Math.abs(Math.sin(angle)) * r, r, 0, -Math.PI / 2, Math.PI / 2, Math.sin(angle) < 0);
				ctx.stroke();
			}
		}
	} else {
		spots(view, clouds, x, y, r, turn * 1.4, "rgba(255, 255, 255, 0.3)", 3);
	}

	// night falls to the lower right
	const shade = ctx.createRadialGradient(x - r * 0.45, y - r * 0.35, r * 0.1, x, y, r * 1.25);
	shade.addColorStop(0, "rgba(0, 0, 0, 0)");
	shade.addColorStop(0.55, "rgba(0, 0, 0, 0.15)");
	shade.addColorStop(1, "rgba(0, 0, 0, 0.94)");
	ctx.fillStyle = shade;
	ctx.fillRect(x - r, y - r, r * 2, r * 2);

	// the collective's lights, brightest on the night side, twinkling
	if (assimilated) {
		lights.forEach((spot, i) => {
			const point = onSphere(spot, turn);
			const night = Math.min(1, Math.max(0.25, point.x + point.y * 0.8 + 0.5));
			if (point.facing > 0) {
				ctx.fillStyle = `rgba(110, 255, 150, ${(0.35 + 0.4 * Math.sin(time * 3 + i)) * night * point.facing + 0.1})`;
				ctx.fillRect(x + point.x * r, y + point.y * r, Math.max(1, r * 0.012), Math.max(1, r * 0.012));
			}
		});
	}
	ctx.restore();

	// atmosphere: a thin glowing ring at the edge
	const air = ctx.createRadialGradient(x, y, 0, x, y, r * 1.08);
	air.addColorStop(0, "rgba(0, 0, 0, 0)");
	air.addColorStop(0.88, "rgba(0, 0, 0, 0)");
	air.addColorStop(0.92, assimilated ? "rgba(120, 255, 150, 0.4)" : "rgba(120, 180, 255, 0.6)");
	air.addColorStop(1, "rgba(0, 0, 0, 0)");
	ctx.fillStyle = air;
	ctx.beginPath();
	ctx.arc(x, y, r * 1.08, 0, Math.PI * 2);
	ctx.fill();
}

// a soft round glow
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]): void {
	const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
	stops.forEach(([at, colour]) => gradient.addColorStop(at, colour));
	ctx.fillStyle = gradient;
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
}

// a beacon's flashing light
function flasher(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, time: number, period: number): void {
	if (time % period < 0.18) {
		glow(ctx, x, y, r, [[0, "rgba(255, 255, 255, 1)"], [0.2, "rgba(255, 80, 60, 0.9)"], [1, "rgba(255, 40, 20, 0)"]]);
	}
}

// the Borg ship: a turning cube that closes in over the first twenty seconds, with a cutting beam when it hits
function cube(view: View): void {
	const { ctx, size, time, since } = view;
	const grow = 1 - (1 - Math.min(1, since / 20)) ** 3;
	const s = size * (0.02 + 0.24 * grow);
	const cy = -size * 0.04;
	const ay = time * 0.12 + 0.6;
	const ax = 0.38;

	// the corners turned and seen in perspective
	const corners = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => {
		const x1 = x * Math.cos(ay) + z * Math.sin(ay);
		const z1 = -x * Math.sin(ay) + z * Math.cos(ay);
		const y1 = y * Math.cos(ax) - z1 * Math.sin(ax);
		const z2 = y * Math.sin(ax) + z1 * Math.cos(ax);
		const p = 4 / (4 + z2);
		return { x: x1 * s * p, y: cy + y1 * s * p, z: z2 };
	});
	const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0], [3, 2, 6, 7]];

	// the faces turned towards the viewer, lit by how squarely they face the light
	ctx.save();
	ctx.shadowColor = "rgba(80, 255, 120, 0.5)";
	ctx.shadowBlur = s * 0.4;
	faces.forEach((face, f) => {
		const [a, b, , d] = face.map(i => corners[i]);
		const normal = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
		if (normal > 0) {
			const point = (u: number, v: number) => {
				const [p0, p1, p2, p3] = face.map(i => corners[i]);
				const top = { x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u };
				const bottom = { x: p3.x + (p2.x - p3.x) * u, y: p3.y + (p2.y - p3.y) * u };
				return { x: top.x + (bottom.x - top.x) * v, y: top.y + (bottom.y - top.y) * v };
			};
			const light = 0.35 + 0.65 * Math.abs(Math.sin(f * 1.7 + ay));
			ctx.fillStyle = `rgb(${Math.round(34 * light + 14)}, ${Math.round(44 * light + 18)}, ${Math.round(36 * light + 14)})`;
			ctx.beginPath();
			face.forEach((i, n) => n ? ctx.lineTo(corners[i].x, corners[i].y) : ctx.moveTo(corners[i].x, corners[i].y));
			ctx.closePath();
			ctx.fill();

			// the machinery: a grid across the face, its lights, and its edges
			ctx.shadowBlur = 0;
			ctx.strokeStyle = "rgba(90, 255, 130, 0.14)";
			ctx.lineWidth = Math.max(1, s * 0.006);
			for (let k = 1; k < 8; k++) {
				const from = point(k / 8, 0);
				const to = point(k / 8, 1);
				const left = point(0, k / 8);
				const right = point(1, k / 8);
				ctx.beginPath();
				ctx.moveTo(from.x, from.y);
				ctx.lineTo(to.x, to.y);
				ctx.moveTo(left.x, left.y);
				ctx.lineTo(right.x, right.y);
				ctx.stroke();
			}
			panels.forEach(panel => {
				const at = point(panel.u, panel.v);
				ctx.fillStyle = `rgba(110, 255, 150, ${0.45 + 0.4 * Math.sin(time * 2 + panel.phase + f)})`;
				ctx.fillRect(at.x, at.y, Math.max(1, s * 0.025), Math.max(1, s * 0.025));
			});
			ctx.strokeStyle = "rgba(130, 255, 170, 0.3)";
			ctx.beginPath();
			face.forEach((i, n) => n ? ctx.lineTo(corners[i].x, corners[i].y) : ctx.moveTo(corners[i].x, corners[i].y));
			ctx.closePath();
			ctx.stroke();
			ctx.shadowBlur = s * 0.4;
		}
	});
	ctx.restore();

	// the cutting beam reaches out towards the viewer when the ship is hit
	const beam = view.time - hitAt;
	if (beam < 0.7) {
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		ctx.strokeStyle = `rgba(120, 255, 150, ${0.9 * (1 - beam / 0.7)})`;
		ctx.lineWidth = size * 0.012;
		ctx.shadowColor = "rgb(120, 255, 150)";
		ctx.shadowBlur = size * 0.03;
		ctx.beginPath();
		ctx.moveTo(0, cy);
		ctx.lineTo(size * 0.1, size * 0.7);
		ctx.stroke();
		ctx.restore();
	}
}

// the scenes' layers by name, drawn in the order the scene gives them; stars and warp are drawn before the others
const scenes: Record<string, (view: View) => void> = {
	stars: () => {},
	warp: () => {},

	// a space station: a dome on a long spindle, with lit windows and a beacon on top
	starbase: ({ ctx, size, time }) => {
		const s = size * 0.14;
		const x = size * 0.3;
		ctx.save();
		const hull = ctx.createLinearGradient(x - s, 0, x + s, 0);
		hull.addColorStop(0, "#9aa0a8");
		hull.addColorStop(1, "#2a2e34");
		ctx.fillStyle = hull;
		ctx.fillRect(x - s * 0.16, -s * 0.7, s * 0.32, s * 2.1);
		ctx.beginPath();
		ctx.ellipse(x, -s * 0.6, s * 0.9, s * 0.55, 0, Math.PI, 0);
		ctx.ellipse(x, -s * 0.6, s * 0.9, s * 0.12, 0, 0, Math.PI);
		ctx.fill();
		ctx.beginPath();
		ctx.ellipse(x, s * 1.4, s * 0.38, s * 0.2, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(255, 230, 160, 0.85)";
		for (let row = 0; row < 3; row++) {
			for (let col = -6 + row; col <= 6 - row; col++) {
				ctx.fillRect(x + col * s * 0.12, -s * (0.68 + row * 0.13), Math.max(1, s * 0.03), Math.max(1, s * 0.02));
			}
		}
		flasher(ctx, x, -s * 1.18, s * 0.25, time, 1.5);
		ctx.restore();
	},

	// a distant planet, and the same seen from orbit, filling the lower part of the view
	planet: view => planet(view, view.size * 0.2, -view.size * 0.04, view.size * 0.1, false),
	"borg-planet": view => planet(view, view.size * 0.2, -view.size * 0.04, view.size * 0.1, true),
	orbit: view => planet(view, 0, view.size * 1.05, view.size * 0.9, false),
	"borg-orbit": view => planet(view, 0, view.size * 1.05, view.size * 0.9, true),

	// an energy distortion: a pulsing core in turning wisps, with sparks circling it
	anomaly: ({ ctx, size, time }) => {
		const r = size * 0.06;
		const pulse = 1 + 0.15 * Math.sin(time * 2.3);
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		glow(ctx, 0, 0, r * 3.2 * pulse, [[0, "rgba(190, 130, 255, 0.55)"], [0.4, "rgba(70, 200, 255, 0.18)"], [1, "rgba(0, 0, 0, 0)"]]);
		ctx.lineWidth = size * 0.004;
		for (let i = 0; i < 7; i++) {
			ctx.save();
			ctx.rotate(time * (0.4 + i * 0.13) * (i % 2 ? 1 : -1) + i);
			ctx.strokeStyle = `rgba(${i % 2 ? 170 : 110}, ${i % 2 ? 140 : 220}, 255, ${0.25 + 0.15 * Math.sin(time * 3 + i)})`;
			ctx.beginPath();
			ctx.ellipse(0, 0, r * (1.2 + i * 0.25) * pulse, r * (0.3 + i * 0.08), 0, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}
		for (let i = 0; i < 40; i++) {
			const angle = time * (0.5 + (i % 5) * 0.2) + i;
			const distance = r * (1 + ((i * 37) % 10) / 5);
			ctx.fillStyle = `rgba(220, 200, 255, ${0.5 + 0.5 * Math.sin(time * 9 + i * 3)})`;
			ctx.fillRect(Math.cos(angle) * distance, Math.sin(angle) * distance * 0.5, 2, 2);
		}
		glow(ctx, 0, 0, r * 0.7, [[0, "rgba(255, 255, 255, 1)"], [0.5, "rgba(200, 180, 255, 0.6)"], [1, "rgba(0, 0, 0, 0)"]]);
		ctx.restore();
	},

	// an open wormhole: spiral arms turning into a blazing core
	wormhole: ({ ctx, size, time }) => {
		const r = size * 0.2;
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		glow(ctx, 0, 0, r * 1.7, [[0, "rgba(140, 180, 255, 0.6)"], [0.5, "rgba(90, 60, 210, 0.3)"], [1, "rgba(0, 0, 0, 0)"]]);
		for (let arm = 0; arm < 9; arm++) {
			const start = arm * Math.PI * 2 / 9 + time * 0.6;
			ctx.strokeStyle = arm % 3 ? "rgba(170, 200, 255, 0.45)" : "rgba(255, 200, 120, 0.4)";
			for (let t = 0; t < 1; t += 0.02) {
				const from = start + t * 4.5;
				const to = start + (t + 0.02) * 4.5;
				ctx.lineWidth = size * 0.014 * (1 - t) + 1;
				ctx.beginPath();
				ctx.moveTo(Math.cos(from) * r * 1.5 * (1 - t), Math.sin(from) * r * 1.5 * (1 - t));
				ctx.lineTo(Math.cos(to) * r * 1.5 * (0.98 - t), Math.sin(to) * r * 1.5 * (0.98 - t));
				ctx.stroke();
			}
		}
		ctx.strokeStyle = `rgba(200, 220, 255, ${0.2 + 0.1 * Math.sin(time * 5)})`;
		ctx.lineWidth = size * 0.006;
		ctx.beginPath();
		ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
		ctx.stroke();
		glow(ctx, 0, 0, r * 0.55, [[0, "rgba(255, 255, 255, 1)"], [0.3, "rgba(200, 230, 255, 0.9)"], [1, "rgba(100, 150, 255, 0)"]]);
		ctx.restore();
	},

	// inside a conduit: rings of light rushing past down a winding tunnel, with streaks along its walls
	conduit: ({ ctx, size, time }) => {
		const rings = 26;
		ctx.save();
		const depth = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.2);
		depth.addColorStop(0, "rgba(255, 255, 255, 1)");
		depth.addColorStop(0.08, "rgba(120, 160, 255, 0.8)");
		depth.addColorStop(0.5, "rgba(20, 20, 90, 0.9)");
		depth.addColorStop(1, "rgba(0, 0, 10, 1)");
		ctx.fillStyle = depth;
		ctx.fillRect(-size * 2, -size * 2, size * 4, size * 4);
		ctx.globalCompositeOperation = "lighter";
		const bend = (z: number) => ({ x: Math.sin(time * 0.8 + z * 4) * size * 0.12 * z, y: Math.cos(time * 0.6 + z * 3) * size * 0.08 * z });
		for (let k = 0; k < rings; k++) {
			const near = (k / rings + time * 0.9) % 1;
			const z = 1 - near * 0.96;
			const centre = bend(z);
			ctx.strokeStyle = `hsla(${210 + 40 * Math.sin(k + time)}, 90%, 72%, ${near ** 1.5 * 0.8})`;
			ctx.lineWidth = Math.min(size * 0.05, size * 0.003 / z);
			ctx.beginPath();
			ctx.ellipse(centre.x, centre.y, size * 0.05 / z, size * 0.045 / z, 0, 0, Math.PI * 2);
			ctx.stroke();
		}
		for (let i = 0; i < 80; i++) {
			const angle = i * 2.39996;
			const near = (i / 80 + time * 1.3) % 1;
			const z = 1 - near * 0.95;
			const z2 = Math.min(1, z + 0.06);
			const a = bend(z);
			const b = bend(z2);
			ctx.strokeStyle = `rgba(220, 235, 255, ${near * 0.7})`;
			ctx.lineWidth = Math.max(1, near * size * 0.004);
			ctx.beginPath();
			ctx.moveTo(b.x + Math.cos(angle) * size * 0.05 / z2, b.y + Math.sin(angle) * size * 0.045 / z2);
			ctx.lineTo(a.x + Math.cos(angle) * size * 0.05 / z, a.y + Math.sin(angle) * size * 0.045 / z);
			ctx.stroke();
		}
		ctx.restore();
	},

	// an ion storm: drifting clouds lit by lightning
	storm: ({ ctx, size, time }) => {
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		for (let i = 0; i < 8; i++) {
			const x = Math.sin(time * 0.05 * (i + 1) + i * 2) * size * 0.6;
			const y = Math.cos(time * 0.04 * (i + 2) + i) * size * 0.35;
			glow(ctx, x, y, size * (0.35 + (i % 3) * 0.1), [[0, i % 2 ? "rgba(90, 110, 230, 0.3)" : "rgba(150, 90, 210, 0.25)"], [1, "rgba(0, 0, 0, 0)"]]);
		}
		const slot = Math.floor(time * 1.7);
		const strike = seeded(slot);
		if (strike() < 0.6 && time * 1.7 - slot < 0.2) {
			ctx.fillStyle = "rgba(180, 200, 255, 0.12)";
			ctx.fillRect(-size * 2, -size * 2, size * 4, size * 4);
			ctx.strokeStyle = "rgba(225, 235, 255, 0.95)";
			ctx.lineWidth = Math.max(1.5, size * 0.004);
			ctx.shadowColor = "rgb(160, 190, 255)";
			ctx.shadowBlur = size * 0.03;
			let x = (strike() - 0.5) * size * 1.4;
			let y = -size * 0.5;
			ctx.beginPath();
			ctx.moveTo(x, y);
			for (let n = 0; n < 12; n++) {
				x += (strike() - 0.5) * size * 0.12;
				y += size * 0.07;
				ctx.lineTo(x, y);
			}
			ctx.stroke();
		}
		ctx.restore();
	},

	"borg-ship": cube,

	// a warning beacon left beside whatever it marks
	beacon: ({ ctx, size, time }) => {
		const x = -size * 0.34;
		const y = size * 0.1;
		const s = size * 0.018;
		ctx.save();
		ctx.fillStyle = "#8a8f98";
		ctx.fillRect(x - s * 0.4, y - s, s * 0.8, s * 2);
		ctx.fillStyle = "#50545c";
		ctx.fillRect(x - s, y - s * 0.15, s * 2, s * 0.3);
		glow(ctx, x, y - s * 1.1, s * 0.8, [[0, "rgba(255, 90, 70, 0.9)"], [1, "rgba(255, 40, 20, 0)"]]);
		flasher(ctx, x, y - s * 1.1, s * 3, time, 1.2);
		ctx.restore();
	}
};

// where each layer's subject sits, as a share of the smaller side from the centre, which magnification brings to the middle
const focuses: Record<string, { x: number; y: number }> = {
	starbase: { x: 0.3, y: 0 },
	planet: { x: 0.2, y: -0.04 },
	"borg-planet": { x: 0.2, y: -0.04 },
	anomaly: { x: 0, y: 0 },
	wormhole: { x: 0, y: 0 },
	"borg-ship": { x: 0, y: -0.04 },
	beacon: { x: -0.34, y: 0.08 }
};

// the stars rushing past at the speed the scene sets, as points, or as streaks at warp
function drawStars(width: number, height: number, size: number, dt: number): void {
	const scale = size * 0.5 * zoom;
	const streaking = speed > 0.2;
	stars.forEach(star => {
		star.z -= speed * dt * 0.5;
		if (star.z <= 0.02) {
			star.z += 1;
			star.x = Math.random() * 4 - 2;
			star.y = Math.random() * 4 - 2;
		}
		const near = 1 - star.z;
		const x = width / 2 + star.x / star.z * scale;
		const y = height / 2 + star.y / star.z * scale;
		ctx.globalAlpha = Math.min(1, 0.2 + near * 1.1);
		if (streaking) {
			const tail = star.z + speed * 0.05;
			ctx.strokeStyle = "rgb(205, 222, 255)";
			ctx.lineWidth = 0.5 + near * 2;
			ctx.beginPath();
			ctx.moveTo(width / 2 + star.x / tail * scale, height / 2 + star.y / tail * scale);
			ctx.lineTo(x, y);
			ctx.stroke();
		} else {
			ctx.fillStyle = "rgb(235, 240, 255)";
			ctx.fillRect(x, y, 0.6 + near * 1.6, 0.6 + near * 1.6);
		}
	});
	ctx.globalAlpha = 1;
}

// draw a frame: shake from a hit, the stars, the scene's layers magnified, then a hit's flash and the fade in after a change
function render(now: number): void {
	const time = now / 1000;
	const dt = Math.min(0.1, time - last);
	const ratio = window.devicePixelRatio || 1;
	const width = Math.round(dom.screen.clientWidth * ratio);
	const height = Math.round(dom.screen.clientHeight * ratio);
	const size = Math.min(width, height);
	const view: View = { ctx, size, time, since: time - changed };
	const hitAge = time - hitAt;
	const focus = layers.map(layer => focuses[layer]).find(Boolean) ?? { x: 0, y: 0 };
	last = time;
	if (dom.screen.width !== width || dom.screen.height !== height) {
		dom.screen.width = width;
		dom.screen.height = height;
	}
	speed += ((layers.includes("warp") ? 1.6 : 0.015) - speed) * Math.min(1, dt * 1.2);
	zoom += (magnify - zoom) * Math.min(1, dt * 4);
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = "#000";
	ctx.fillRect(0, 0, width, height);
	if (hitAge < 0.6) {
		const shake = (1 - hitAge / 0.6) * size * (hitShielded ? 0.008 : 0.02);
		ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
	}
	if (layers.includes("stars") || layers.includes("warp")) {
		drawStars(width, height, size, dt);
	}
	ctx.save();
	ctx.translate(width / 2, height / 2);
	ctx.scale(zoom, zoom);
	ctx.translate(-focus.x * size * Math.min(1, zoom - 1), -focus.y * size * Math.min(1, zoom - 1));
	layers.forEach(layer => {
		ctx.save();
		scenes[layer]?.(view);
		ctx.restore();
	});
	ctx.restore();

	// a hit: the shields shimmer blue, or the hull takes it in a burst of fire
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	if (hitAge < 0.6) {
		const fade = 1 - hitAge / 0.6;
		if (hitShielded) {
			const bubble = ctx.createRadialGradient(width / 2, height / 2, size * 0.25, width / 2, height / 2, Math.max(width, height) * 0.7);
			bubble.addColorStop(0, "rgba(120, 180, 255, 0)");
			bubble.addColorStop(1, `rgba(140, 200, 255, ${0.55 * fade})`);
			ctx.fillStyle = bubble;
		} else {
			ctx.fillStyle = `rgba(255, 120, 50, ${0.4 * fade})`;
		}
		ctx.fillRect(0, 0, width, height);
	}
	ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0, 1 - view.since / 0.5)})`;
	ctx.fillRect(0, 0, width, height);
	frame = requestAnimationFrame(render);
}

// show what the main viewer shows, or hide it, running the animation only while it is visible
export function showScreen(screen: Screen | null): void {
	dom.viewer.hidden = screen === null;
	if (screen) {
		if (screen.scene !== scene || !frame) {
			scene = screen.scene;
			layers = scene.split("+");
			changed = performance.now() / 1000;
		}
		magnify = screen.magnify;
		dom.viewerZoom.textContent = screen.magnify === 1 ? "" : `Magnification ×${screen.magnify}`;
		if (!frame) {
			last = performance.now() / 1000;
			frame = requestAnimationFrame(render);
		}
	} else {
		cancelAnimationFrame(frame);
		frame = 0;
	}
}

// the ship is hit: shake the viewer, with a shimmer when the shields take it
export function hit(shielded: boolean): void {
	hitAt = performance.now() / 1000;
	hitShielded = shielded;
}

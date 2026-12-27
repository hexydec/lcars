// the things the main viewer draws: planets of each class, stars, wormholes and sensor contacts, where a pose puts them, and the field
// of stars the ship flies through; stations are in stations.ts

import { height, width, type Terrain, type World } from "./terrain.ts";

// a frame of the viewer as something is drawn in it, measured against the smaller side, with the origin at the centre
export type View = {
	ctx: CanvasRenderingContext2D;
	size: number;

	// seconds since the page loaded, since the layer appeared, and since the ship was last hit
	time: number;
	since: number;
	hit: number;
};

// a star in the field the ship flies through, across and up from the centre of the view, and how far off it is
export type Star = { x: number; y: number; z: number };

// a ring of a conduit's wall, or a streak along it, at an angle round the wall, and how far off it is, as the stars are
export type Wall = { ring: boolean; angle: number; z: number };

// a point on a sphere's surface, with a size for features such as craters
type Spot = { lon: number; lat: number; radius: number };

// how a planet looks: its surface from the lit side to the dark, its terrain or craters, its clouds, the bands of a gas giant, and the
// glow of its atmosphere
export type Look = {
	light: string;
	dark: string;
	terrain: Terrain | null;
	craters: string | null;
	clouds: string | null;
	bands: string | null;
	air: string | null;
	assimilated: boolean;
};

// where a planet, station or star is drawn, as a share of the smaller side from the centre, with its radius, or a station's scale
export type Pose = { x: number; y: number; r: number };

// a repeatable sequence of random numbers, so the planets and the cube look the same each time
export function seeded(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const random = seeded(47391);
export const stars: Star[] = Array.from({ length: 900 }, () => ({ x: random() * 4 - 2, y: random() * 4 - 2, z: random() }));

// the rings and streaks of a conduit's walls, spread along it
export const walls: Wall[] = [
	...Array.from({ length: 26 }, (_, k) => ({ ring: true, angle: k, z: (k + 1) / 26 })),
	...Array.from({ length: 80 }, (_, i) => ({ ring: false, angle: i * 2.39996, z: (i + 1) / 80 }))
];

// clouds, and the lights of an assimilated world
const clouds: Spot[] = Array.from({ length: 50 }, () => ({ lon: random() * Math.PI * 2, lat: (random() - 0.5) * 2.6, radius: 0.03 + random() * 0.06 }));
const lights: Spot[] = Array.from({ length: 420 }, () => ({ lon: random() * Math.PI * 2, lat: Math.asin(random() * 2 - 1) * 0.95, radius: random() }));

// the lights on each face of the cube, as positions across the face
export const panels: { u: number; v: number; phase: number }[] = Array.from({ length: 30 }, () => ({ u: random(), v: random(), phase: random() * 10 }));

// the craters of an airless world
const craters: Spot[] = Array.from({ length: 90 }, () => ({ lon: random() * Math.PI * 2, lat: Math.asin(random() * 2 - 1), radius: 0.015 + random() ** 3 * 0.12 }));

// a wormhole's vortex: streaks of light in blues and violets, each its own share of the way in from the rim, curling round as it
// goes, and the stars drawn in along it, each its own way round and speed, from a sequence of its own so the planets stay as they are
const swirl = seeded(986),
		hues = ["110, 150, 255", "150, 115, 255", "205, 215, 255", "185, 120, 235", "90, 120, 230"],
		streaks = Array.from({ length: 110 }, () => ({ angle: swirl() * Math.PI * 2, from: 0.35 + swirl() * 0.65, span: 0.2 + swirl() * 0.4, width: 0.005 + swirl() * 0.015, alpha: 0.08 + swirl() * 0.22, hue: hues[Math.floor(swirl() * hues.length)] })),
		motes = Array.from({ length: 45 }, () => ({ angle: swirl() * Math.PI * 2, phase: swirl(), speed: 0.08 + swirl() * 0.15, size: 0.004 + swirl() * 0.01 })),
		haze = Array.from({ length: 40 }, () => ({ angle: swirl() * Math.PI * 2, out: 0.25 + swirl() * 0.75, size: 0.12 + swirl() * 0.2, alpha: 0.06 + swirl() * 0.1, hue: hues[Math.floor(swirl() * hues.length)] }));

// planets by class, and an assimilated world
export const looks: Record<string, Look> = {
	M: {
		light: "#3c78c0", dark: "#0d2a55", craters: null, clouds: null, bands: null, air: "rgba(120, 180, 255, 0.6)", assimilated: false,
		terrain: { seed: 11, deep: [12, 38, 88], shallow: [46, 112, 178], low: [74, 118, 56], high: [128, 116, 88], dry: [170, 150, 102], land: 0.32, water: true, caps: true, clouds: { colour: [255, 255, 255], cover: 0.85 } }
	},
	L: {
		light: "#6a8a50", dark: "#1f2c16", craters: null, clouds: null, bands: null, air: "rgba(170, 210, 255, 0.45)", assimilated: false,
		terrain: { seed: 23, deep: [22, 52, 64], shallow: [54, 104, 100], low: [46, 82, 38], high: [92, 104, 66], dry: [104, 116, 64], land: 0.6, water: true, caps: false, clouds: { colour: [255, 255, 255], cover: 0.6 } }
	},
	O: {
		light: "#2a6ad0", dark: "#061c48", craters: null, clouds: null, bands: null, air: "rgba(120, 180, 255, 0.6)", assimilated: false,
		terrain: { seed: 37, deep: [6, 28, 76], shallow: [36, 110, 196], low: [96, 138, 70], high: [140, 130, 96], dry: null, land: 0.06, water: true, caps: true, clouds: { colour: [255, 255, 255], cover: 0.9 } }
	},
	K: {
		light: "#b06a48", dark: "#3a1a10", craters: null, clouds: null, bands: null, air: "rgba(255, 170, 120, 0.35)", assimilated: false,
		terrain: { seed: 41, deep: [104, 50, 32], shallow: [136, 68, 44], low: [186, 104, 66], high: [222, 170, 128], dry: [164, 80, 48], land: 0.7, water: false, caps: true, clouds: { colour: [255, 230, 210], cover: 0.2 } }
	},
	H: {
		light: "#d8b070", dark: "#4a3018", craters: null, clouds: null, bands: null, air: "rgba(255, 210, 150, 0.3)", assimilated: false,
		terrain: { seed: 53, deep: [130, 86, 46], shallow: [176, 124, 72], low: [214, 174, 112], high: [236, 214, 168], dry: [196, 138, 80], land: 0.5, water: false, caps: false, clouds: null }
	},
	N: { light: "#e0c888", dark: "#5a4a20", terrain: null, craters: null, clouds: "rgba(255, 244, 210, 0.45)", bands: null, air: "rgba(255, 230, 160, 0.45)", assimilated: false },
	P: {
		light: "#e8f0f6", dark: "#4a6070", craters: null, clouds: null, bands: null, air: "rgba(200, 230, 255, 0.5)", assimilated: false,
		terrain: { seed: 67, deep: [52, 76, 98], shallow: [110, 144, 168], low: [222, 232, 240], high: [248, 251, 255], dry: [184, 204, 220], land: 0.62, water: true, caps: true, clouds: { colour: [255, 255, 255], cover: 0.5 } }
	},
	D: { light: "#9a9a96", dark: "#262626", terrain: null, craters: "rgba(60, 60, 58, 0.7)", clouds: null, bands: null, air: null, assimilated: false },
	B: { light: "#8a6a5a", dark: "#2a1810", terrain: null, craters: "rgba(255, 110, 40, 0.55)", clouds: null, bands: null, air: null, assimilated: false },
	J: { light: "#d8b080", dark: "#4a3018", terrain: null, craters: null, clouds: null, bands: "rgba(120, 70, 40, 0.4)", air: "rgba(255, 220, 180, 0.3)", assimilated: false },
	Y: {
		light: "#ff7030", dark: "#3a0804", craters: null, clouds: null, bands: null, air: "rgba(255, 120, 60, 0.5)", assimilated: false,
		terrain: { seed: 79, deep: [255, 168, 60], shallow: [220, 76, 24], low: [64, 24, 14], high: [118, 48, 26], dry: null, land: 0.62, water: false, caps: false, clouds: { colour: [70, 24, 12], cover: 0.55 } }
	},
	borg: {
		light: "#5b605a", dark: "#1a1d1a", craters: null, clouds: null, bands: null, air: "rgba(120, 255, 150, 0.4)", assimilated: true,
		terrain: { seed: 97, deep: [26, 30, 26], shallow: [46, 50, 46], low: [76, 82, 76], high: [108, 112, 104], dry: null, land: 0.6, water: false, caps: false, clouds: null }
	}
};

// the colour of each kind of star
export const suns: Record<string, string> = { yellow: "255, 240, 180", orange: "255, 190, 110", red: "255, 120, 90", white: "240, 245, 255", blue: "170, 200, 255" };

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

// a disc of a size in pixels, with each pixel's row and column of the map, -1 outside, and how lit it is and how much the sun glints
type Disc = { row: Int32Array; column: Float32Array; light: Float32Array; glint: Float32Array; image: ImageData; canvas: HTMLCanvasElement };

// the sizes discs are drawn at, the smallest that fits a planet then scaled to it, and the sun's direction, from the upper left
const discSizes = [96, 192, 384, 768],
		sun = [-0.55, -0.45, 0.7].map((part, _, all) => part / Math.hypot(...all));

// a world's map: being made away from the page, made, or failed, when the planet keeps its plain colours
type Mapping = { state: "making" } | { state: "made"; world: World } | { state: "failed" };

// the maps of the worlds seen, and the discs drawn, by size
const worlds = new Map<Terrain, Mapping>(),
		discs = new Map<number, Disc>();

// a world's map, made away from the page the first time it is asked for, so null until it is ready, or when it couldn't be made
function mapOf(terrain: Terrain): World | null {
	if (!worlds.has(terrain)) {
		const worker = new Worker(new URL("./cartography.ts", import.meta.url), { type: "module" });
		worlds.set(terrain, { state: "making" });
		worker.addEventListener("message", (event: MessageEvent<World>) => {
			worlds.set(terrain, { state: "made", world: event.data });
			worker.terminate();
		});
		worker.addEventListener("error", (event: ErrorEvent) => {
			console.error(`Unable to map a world: ${event.message}`);
			worlds.set(terrain, { state: "failed" });
			worker.terminate();
		});
		worker.postMessage(terrain);
	}
	const found = worlds.get(terrain)!;
	return found.state === "made" ? found.world : null;
}

// a disc of a size: where each pixel falls on the map, and its light and glint from the sun
function disc(size: number): Disc {
	const found: Disc = { row: new Int32Array(size * size).fill(-1), column: new Float32Array(size * size), light: new Float32Array(size * size), glint: new Float32Array(size * size), image: new ImageData(size, size), canvas: document.createElement("canvas") };
	found.canvas.width = found.canvas.height = size;
	for (let py = 0; py < size; py++) {
		for (let px = 0; px < size; px++) {
			const nx = (px + 0.5) / size * 2 - 1,
					ny = (py + 0.5) / size * 2 - 1,
					inside = 1 - nx * nx - ny * ny;
			if (inside > 0) {
				const nz = Math.sqrt(inside),
						at = py * size + px,
						facing = nx * sun[0] + ny * sun[1] + nz * sun[2];
				found.row[at] = Math.min(height - 1, Math.floor((0.5 + Math.asin(ny) / Math.PI) * height)) * width;
				found.column[at] = (Math.atan2(nx, nz) / (Math.PI * 2) + 1) * width;
				found.light[at] = 0.62 + 0.38 * Math.max(0, facing);
				found.glint[at] = facing > 0 ? Math.max(0, 2 * facing * nz - sun[2]) ** 24 * 140 : 0;
			}
		}
	}
	return found;
}

// a world's map wrapped round a disc turned so far, its clouds turning faster than the ground, with the sun glinting off its seas
function surface(ctx: CanvasRenderingContext2D, world: World, x: number, y: number, r: number, turn: number): void {
	const size = discSizes.find(item => item >= r * 2) ?? discSizes.at(-1)!,
			shown = discs.get(size) ?? disc(size),
			data = shown.image.data,
			ground = turn / (Math.PI * 2) * width,
			sky = ground * 1.4,
			cover = world.clouded ?? [0, 0, 0],
			last = width - 1;
	discs.set(size, shown);
	for (let at = 0, out = 0; at < shown.row.length; at++, out += 4) {
		const row = shown.row[at];
		if (row >= 0) {
			const point = row + ((shown.column[at] + ground) & last),
					cloud = world.clouded ? world.cloud[row + ((shown.column[at] + sky) & last)] / 255 : 0,
					light = shown.light[at],
					glint = world.water[point] ? shown.glint[at] * (1 - cloud) : 0;
			data[out] = (world.red[point] + (cover[0] - world.red[point]) * cloud) * light + glint;
			data[out + 1] = (world.green[point] + (cover[1] - world.green[point]) * cloud) * light + glint;
			data[out + 2] = (world.blue[point] + (cover[2] - world.blue[point]) * cloud) * light + glint;
			data[out + 3] = 255;
		}
	}
	shown.canvas.getContext("2d")!.putImageData(shown.image, 0, 0);
	ctx.drawImage(shown.canvas, x - r, y - r, r * 2, r * 2);
}

// a planet lit from the upper left: its surface, land, bands and cloud, or the grey grid and green lights of an assimilated world
export function planet(view: View, x: number, y: number, r: number, look: Look): void {
	const { ctx, time } = view;
	const turn = time * 0.03;

	// the surface, clipped to the disc
	ctx.save();
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.clip();
	const world = look.terrain ? mapOf(look.terrain) : null;
	if (world) {
		surface(ctx, world, x, y, r, turn);
	} else {
		const gradient = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
		gradient.addColorStop(0, look.light);
		gradient.addColorStop(1, look.dark);
		ctx.fillStyle = gradient;
		ctx.fillRect(x - r, y - r, r * 2, r * 2);
	}
	if (look.craters) {
		spots(view, craters, x, y, r, turn, look.craters);
	}

	// a gas giant's bands, wider and fainter in turn, with a storm drifting across them
	if (look.bands) {
		const faded = ctx.globalAlpha;
		ctx.fillStyle = look.bands;
		for (let band = 0; band < 9; band++) {
			ctx.globalAlpha = faded * (0.4 + 0.6 * Math.abs(Math.sin(band * 2.1)));
			ctx.fillRect(x - r, y - r + band * r * 0.23 + Math.sin(band) * r * 0.04, r * 2, r * (0.05 + 0.06 * Math.abs(Math.cos(band * 1.3))));
		}
		ctx.globalAlpha = faded;
		spots(view, [{ lon: 1.2, lat: -0.35, radius: 0.12 }], x, y, r, turn * 1.6, look.bands, 1.6);
	}

	// an assimilated world's surface grid: lines of latitude, then meridians as they turn
	if (look.assimilated) {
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
	} else if (look.clouds) {
		spots(view, clouds, x, y, r, turn * 1.4, look.clouds, 3);
	}

	// night falls to the lower right
	const shade = ctx.createRadialGradient(x - r * 0.45, y - r * 0.35, r * 0.1, x, y, r * 1.25);
	shade.addColorStop(0, "rgba(0, 0, 0, 0)");
	shade.addColorStop(0.55, "rgba(0, 0, 0, 0.15)");
	shade.addColorStop(1, "rgba(0, 0, 0, 0.94)");
	ctx.fillStyle = shade;
	ctx.fillRect(x - r, y - r, r * 2, r * 2);

	// the collective's lights, brightest on the night side, twinkling
	if (look.assimilated) {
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
	if (look.air) {
		const air = ctx.createRadialGradient(x, y, 0, x, y, r * 1.08);
		air.addColorStop(0, "rgba(0, 0, 0, 0)");
		air.addColorStop(0.88, "rgba(0, 0, 0, 0)");
		air.addColorStop(0.92, look.air);
		air.addColorStop(1, "rgba(0, 0, 0, 0)");
		ctx.fillStyle = air;
		ctx.beginPath();
		ctx.arc(x, y, r * 1.08, 0, Math.PI * 2);
		ctx.fill();
	}
}

// a soft round glow
export function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]): void {
	const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
	stops.forEach(([at, colour]) => gradient.addColorStop(at, colour));
	ctx.fillStyle = gradient;
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
}

// a beacon's flashing light
export function flasher(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, time: number, period: number): void {
	if (time % period < 0.18) {
		glow(ctx, x, y, r, [[0, "rgba(255, 255, 255, 1)"], [0.2, "rgba(255, 80, 60, 0.9)"], [1, "rgba(255, 40, 20, 0)"]]);
	}
}

// a warning beacon: a grey mast with a crossbar, and a red light on top, flashing
export function beacon({ ctx, size, time }: View, at: Pose): void {
	const x = at.x * size,
			y = at.y * size,
			s = at.r * size;
	ctx.save();
	ctx.fillStyle = "#8a8f98";
	ctx.fillRect(x - s * 0.4, y - s, s * 0.8, s * 2);
	ctx.fillStyle = "#50545c";
	ctx.fillRect(x - s, y - s * 0.15, s * 2, s * 0.3);
	glow(ctx, x, y - s * 1.1, s * 0.8, [[0, "rgba(255, 90, 70, 0.9)"], [1, "rgba(255, 40, 20, 0)"]]);
	flasher(ctx, x, y - s * 1.1, Math.max(s * 3, size * 0.006), time, 1.2);
	ctx.restore();
}

// a star: a bright core in a glow of its colour, gently twinkling
export function star({ ctx, size, time }: View, arg: string | undefined, at: Pose): void {
	const colour = suns[arg ?? "yellow"] ?? suns.yellow;
	const r = size * at.r;
	ctx.globalCompositeOperation = "lighter";
	glow(ctx, size * at.x, size * at.y, r * 6.3 * (1 + 0.04 * Math.sin(time * 1.7)), [[0, `rgba(${colour}, 0.37)`], [1, `rgba(${colour}, 0)`]]);
	glow(ctx, size * at.x, size * at.y, r, [[0, "rgba(255, 255, 255, 1)"], [0.4, `rgba(${colour}, 0.9)`], [1, `rgba(${colour}, 0)`]]);
}

// an energy distortion, as a sensor contact or a wormhole of the anomaly look appears: a pulsing core in turning wisps, with sparks
// circling it
export function anomaly({ ctx, size, time }: View, at: Pose): void {
	const r = size * at.r;
	const pulse = 1 + 0.15 * Math.sin(time * 2.3);
	ctx.save();
	ctx.translate(size * at.x, size * at.y);
	ctx.globalCompositeOperation = "lighter";
	glow(ctx, 0, 0, r * 3.2 * pulse, [[0, "rgba(190, 130, 255, 0.55)"], [0.4, "rgba(70, 200, 255, 0.18)"], [1, "rgba(0, 0, 0, 0)"]]);
	ctx.lineWidth = Math.max(1, r * 0.067);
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
}

// how wide a conduit is as far off as the stars, as a share of the view's smaller side, and how far out a wormhole's vortex reaches,
// as a share of its radius
const bore = 0.05;
const vortexRim = 1.5;

// the inside of a conduit that ends as far off as the stars at a depth: the glow of the tunnel, with the rings of light and the
// streaks along its winding walls, which wind on the way but meet straight ahead at the end; once the end is in view, no more rings
// come, and the walls end at an opening the width of the conduit, where the far mouth is
export function conduit({ ctx, size, time }: View, items: Wall[], end: number): void {
	const around = items.filter(item => item.z < end),
			furthest = Math.min(1, end),
			wind = (z: number) => ({ x: Math.sin(time * 0.8 + z * 4) * size * 0.12 * z, y: Math.cos(time * 0.6 + z * 3) * size * 0.08 * z }),
			bend = (z: number) => ({ x: wind(z).x - wind(furthest).x * z / furthest, y: wind(z).y - wind(furthest).y * z / furthest });
	if (end > 0.02) {
		const depth = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.2);
		depth.addColorStop(0, "rgba(255, 255, 255, 1)");
		depth.addColorStop(0.08, "rgba(120, 160, 255, 0.8)");
		depth.addColorStop(0.5, "rgba(20, 20, 90, 0.9)");
		depth.addColorStop(1, "rgba(0, 0, 10, 1)");
		ctx.fillStyle = depth;
		ctx.beginPath();
		ctx.rect(-size * 2, -size * 2, size * 4, size * 4);
		if (end < 1) {
			ctx.ellipse(0, 0, size * bore / end, size * bore * 0.9 / end, 0, 0, Math.PI * 2);
		}
		ctx.fill("evenodd");

		// each ring round the tunnel, and each streak a little way along its wall, brighter as it nears
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		around.forEach(item => {
			const near = 1 - item.z,
					far = Math.min(1, end, item.z + 0.06),
					at = bend(item.z),
					from = bend(far);
			if (item.ring) {
				ctx.strokeStyle = `hsla(${210 + 40 * Math.sin(item.angle + time)}, 90%, 72%, ${near ** 1.5 * 0.8})`;
				ctx.lineWidth = Math.min(size * bore, size * 0.003 / item.z);
				ctx.beginPath();
				ctx.ellipse(at.x, at.y, size * bore / item.z, size * bore * 0.9 / item.z, 0, 0, Math.PI * 2);
			} else {
				ctx.strokeStyle = `rgba(220, 235, 255, ${near * 0.7})`;
				ctx.lineWidth = Math.max(1, near * size * 0.004);
				ctx.beginPath();
				ctx.moveTo(from.x + Math.cos(item.angle) * size * bore / far, from.y + Math.sin(item.angle) * size * bore * 0.9 / far);
				ctx.lineTo(at.x + Math.cos(item.angle) * size * bore / item.z, at.y + Math.sin(item.angle) * size * bore * 0.9 / item.z);
			}
			ctx.stroke();
		});
		ctx.restore();
	}
}

// where a point of a wormhole's vortex lies, a share of the way out from its middle to its rim, curling further round and turning
// faster the further in it is
function curl(r: number, angle: number, out: number, time: number): { x: number; y: number } {
	const round = angle + 2.8 * (1 - out) + time * (0.25 + 0.9 * (1 - out));
	return { x: Math.cos(round) * r * vortexRim * out, y: Math.sin(round) * r * vortexRim * out };
}

// the width of the images the vortex is drawn into, in pixels, and its radius in them, leaving room for the blur round its rim
const vortexWidth = 640,
		vortexRadius = vortexWidth / 3.8;

// the vortex's outer and inner rings, each with the haze and streaks that start in it, and how fast each turns, in radians a second,
// the inner faster so it swirls inwards; drawn once, the first time a wormhole is seen
const vortexRings = [{ from: 0.55, to: 2, turns: 0.45 }, { from: 0, to: 0.55, turns: 0.9 }];
let vortexImages: HTMLCanvasElement[] | null = null;

// draw a ring of the vortex into an image: its haze, then each streak wide and faint, then narrower and brighter, so it is blurred
// at its edges
function drawRing(ring: { from: number; to: number }): HTMLCanvasElement {
	const image = document.createElement("canvas"),
			ctx = image.getContext("2d")!,
			r = vortexRadius,
			within = (out: number) => out >= ring.from && out < ring.to;
	image.width = vortexWidth;
	image.height = vortexWidth;
	ctx.translate(vortexWidth / 2, vortexWidth / 2);
	ctx.globalCompositeOperation = "lighter";
	ctx.lineCap = "round";
	haze.filter(cloud => within(cloud.out)).forEach(cloud => {
		const point = curl(r, cloud.angle, cloud.out, 0);
		glow(ctx, point.x, point.y, r * cloud.size, [[0, `rgba(${cloud.hue}, ${cloud.alpha})`], [1, `rgba(${cloud.hue}, 0)`]]);
	});
	streaks.filter(streak => within(streak.from - streak.span / 2)).forEach(streak => {
		ctx.beginPath();
		for (let k = 0; k <= 14; k++) {
			const point = curl(r, streak.angle, Math.max(0.04, streak.from - streak.span * k / 14), 0);
			if (k) {
				ctx.lineTo(point.x, point.y);
			} else {
				ctx.moveTo(point.x, point.y);
			}
		}
		[[7, 0.12], [3, 0.3], [1, 0.9]].forEach(([wide, bright]) => {
			ctx.strokeStyle = `rgba(${streak.hue}, ${streak.alpha * bright})`;
			ctx.lineWidth = r * streak.width * wide;
			ctx.stroke();
		});
	});
	return image;
}

// an open wormhole: a soft vortex of blue and violet light swirling into a blazing white core, its rings turning, with stars drawn
// in along it
export function wormhole({ ctx, size, time }: View, at: Pose): void {
	const r = size * at.r,
			scale = r / vortexRadius;
	vortexImages ??= vortexRings.map(drawRing);
	ctx.save();
	ctx.translate(size * at.x, size * at.y);
	ctx.globalCompositeOperation = "lighter";
	glow(ctx, 0, 0, r * 1.9, [[0, "rgba(120, 140, 255, 0.5)"], [0.45, "rgba(80, 50, 190, 0.28)"], [1, "rgba(0, 0, 0, 0)"]]);
	vortexImages.forEach((image, i) => {
		ctx.save();
		ctx.rotate(time * vortexRings[i].turns);
		ctx.drawImage(image, -vortexWidth / 2 * scale, -vortexWidth / 2 * scale, vortexWidth * scale, vortexWidth * scale);
		ctx.restore();
	});
	ctx.fillStyle = "rgb(235, 240, 255)";
	motes.forEach(mote => {
		const out = 1 - (time * mote.speed + mote.phase) % 1,
				point = curl(r, mote.angle, out, time),
				dot = Math.max(1, r * mote.size * out * 2);
		ctx.globalAlpha = Math.min(1, 4 * out * (1 - out));
		ctx.fillRect(point.x - dot / 2, point.y - dot / 2, dot, dot);
	});
	ctx.globalAlpha = 1;
	glow(ctx, 0, 0, r * 0.8, [[0, "rgba(255, 255, 255, 1)"], [0.3, "rgba(235, 240, 255, 0.9)"], [0.7, "rgba(150, 170, 255, 0.3)"], [1, "rgba(100, 120, 255, 0)"]]);
	ctx.restore();
}

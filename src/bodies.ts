// the things the main viewer draws: planets of each class, stations and stars, where a pose puts them, and the field of stars
// the ship flies through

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

// a point on a sphere's surface, with a size for features such as continents
type Spot = { lon: number; lat: number; radius: number };

// how a planet looks: its surface from the lit side to the dark, its land, islands or craters, its clouds, the bands of a gas giant,
// and the glow of its atmosphere
export type Look = {
	light: string;
	dark: string;
	land: { spots: "continents" | "islands" | "craters"; colour: string } | null;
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

// continents and clouds in clusters, and the lights of an assimilated world
const continents: Spot[] = Array.from({ length: 7 }, () => ({ lon: random() * Math.PI * 2, lat: (random() - 0.5) * 2.2 })).flatMap(centre =>
	Array.from({ length: 16 }, () => ({ lon: centre.lon + (random() - 0.5) * 0.8, lat: centre.lat + (random() - 0.5) * 0.5, radius: 0.05 + random() * 0.1 }))
);
const clouds: Spot[] = Array.from({ length: 50 }, () => ({ lon: random() * Math.PI * 2, lat: (random() - 0.5) * 2.6, radius: 0.03 + random() * 0.06 }));
const lights: Spot[] = Array.from({ length: 420 }, () => ({ lon: random() * Math.PI * 2, lat: Math.asin(random() * 2 - 1) * 0.95, radius: random() }));

// the lights on each face of the cube, as positions across the face
export const panels: { u: number; v: number; phase: number }[] = Array.from({ length: 30 }, () => ({ u: random(), v: random(), phase: random() * 10 }));

// the scattered islands of an ocean world, and the craters of an airless one
const islands: Spot[] = continents.filter((_, i) => i % 5 === 0).map(spot => ({ ...spot, radius: spot.radius * 0.45 }));
const craters: Spot[] = Array.from({ length: 90 }, () => ({ lon: random() * Math.PI * 2, lat: Math.asin(random() * 2 - 1), radius: 0.015 + random() ** 3 * 0.12 }));
const surfaces = { continents, islands, craters };

// planets by class, and an assimilated world
export const looks: Record<string, Look> = {
	M: { light: "#3c78c0", dark: "#0d2a55", land: { spots: "continents", colour: "rgba(98, 140, 70, 0.95)" }, clouds: "rgba(255, 255, 255, 0.3)", bands: null, air: "rgba(120, 180, 255, 0.6)", assimilated: false },
	L: { light: "#6a8a50", dark: "#1f2c16", land: { spots: "continents", colour: "rgba(60, 92, 44, 0.9)" }, clouds: "rgba(255, 255, 255, 0.2)", bands: null, air: "rgba(170, 210, 255, 0.45)", assimilated: false },
	O: { light: "#2a6ad0", dark: "#061c48", land: { spots: "islands", colour: "rgba(110, 150, 80, 0.9)" }, clouds: "rgba(255, 255, 255, 0.35)", bands: null, air: "rgba(120, 180, 255, 0.6)", assimilated: false },
	K: { light: "#b06a48", dark: "#3a1a10", land: { spots: "continents", colour: "rgba(130, 62, 40, 0.85)" }, clouds: "rgba(255, 230, 210, 0.06)", bands: null, air: "rgba(255, 170, 120, 0.35)", assimilated: false },
	H: { light: "#d8b070", dark: "#4a3018", land: { spots: "continents", colour: "rgba(176, 124, 70, 0.8)" }, clouds: null, bands: null, air: "rgba(255, 210, 150, 0.3)", assimilated: false },
	N: { light: "#e0c888", dark: "#5a4a20", land: null, clouds: "rgba(255, 244, 210, 0.45)", bands: null, air: "rgba(255, 230, 160, 0.45)", assimilated: false },
	P: { light: "#e8f0f6", dark: "#4a6070", land: { spots: "continents", colour: "rgba(180, 204, 222, 0.8)" }, clouds: "rgba(255, 255, 255, 0.2)", bands: null, air: "rgba(200, 230, 255, 0.5)", assimilated: false },
	D: { light: "#9a9a96", dark: "#262626", land: { spots: "craters", colour: "rgba(60, 60, 58, 0.7)" }, clouds: null, bands: null, air: null, assimilated: false },
	B: { light: "#8a6a5a", dark: "#2a1810", land: { spots: "craters", colour: "rgba(255, 110, 40, 0.55)" }, clouds: null, bands: null, air: null, assimilated: false },
	J: { light: "#d8b080", dark: "#4a3018", land: null, clouds: null, bands: "rgba(120, 70, 40, 0.4)", air: "rgba(255, 220, 180, 0.3)", assimilated: false },
	Y: { light: "#ff7030", dark: "#3a0804", land: { spots: "continents", colour: "rgba(255, 200, 80, 0.7)" }, clouds: "rgba(60, 20, 10, 0.3)", bands: null, air: "rgba(255, 120, 60, 0.5)", assimilated: false },
	borg: { light: "#5b605a", dark: "#1a1d1a", land: { spots: "continents", colour: "rgba(30, 34, 30, 0.8)" }, clouds: null, bands: null, air: "rgba(120, 255, 150, 0.4)", assimilated: true }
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

// a planet lit from the upper left: its surface, land, bands and cloud, or the grey grid and green lights of an assimilated world
export function planet(view: View, x: number, y: number, r: number, look: Look): void {
	const { ctx, time } = view;
	const turn = time * 0.03;

	// the surface, clipped to the disc
	ctx.save();
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.clip();
	const surface = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
	surface.addColorStop(0, look.light);
	surface.addColorStop(1, look.dark);
	ctx.fillStyle = surface;
	ctx.fillRect(x - r, y - r, r * 2, r * 2);
	if (look.land) {
		spots(view, surfaces[look.land.spots], x, y, r, turn, look.land.colour);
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
// a space station: a dome on a long spindle, with lit windows and a beacon on top
export function station({ ctx, size, time }: View, at: Pose): void {
	const s = size * 0.14 * at.r;
	const x = size * at.x;
	const y = size * at.y;
	ctx.save();
	const hull = ctx.createLinearGradient(x - s, 0, x + s, 0);
	hull.addColorStop(0, "#9aa0a8");
	hull.addColorStop(1, "#2a2e34");
	ctx.fillStyle = hull;
	ctx.fillRect(x - s * 0.16, y - s * 0.7, s * 0.32, s * 2.1);
	ctx.beginPath();
	ctx.ellipse(x, y - s * 0.6, s * 0.9, s * 0.55, 0, Math.PI, 0);
	ctx.ellipse(x, y - s * 0.6, s * 0.9, s * 0.12, 0, 0, Math.PI);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(x, y + s * 1.4, s * 0.38, s * 0.2, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = "rgba(255, 230, 160, 0.85)";
	for (let row = 0; row < 3; row++) {
		for (let col = -6 + row; col <= 6 - row; col++) {
			ctx.fillRect(x + col * s * 0.12, y - s * (0.68 + row * 0.13), Math.max(1, s * 0.03), Math.max(1, s * 0.02));
		}
	}
	flasher(ctx, x, y - s * 1.18, s * 0.25, time, 1.5);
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

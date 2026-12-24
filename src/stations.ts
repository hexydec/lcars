import { flasher, glow, type Pose, type View } from "./bodies.ts";
import type { Bay } from "./flight.ts";

// the space stations the main viewer draws, after the kinds Starfleet uses, and the docking bay beside each, which a ship glides into
// to dock: a bulkhead above and one below, open at both ends and at the sides, held apart by pillars and joined to the station

// a point as the camera sees it: how far ahead, to the right and above it is, in a system's units
type Point = { f: number; s: number; u: number };

// a docking bay's size, in a system's units: its length, its width, the height between its bulkheads, how thick they are, and how wide
// its pillars and the struts joining it to the station are
const bayLength = 0.014;
const bayWidth = 0.007;
const bayHeight = 0.0032;
const bulkhead = 0.0006;
const pillar = 0.0003;
const strut = 0.00025;

// how near the camera a point must be ahead of it to be drawn, in a system's units
const nearest = 0.0002;

// the pillars down each side of a bay, as shares of the way along it from its middle to its ends, none near the front so a docked
// ship sees its station clearly, the lights down its middle, and the most a light spreads, as a share of the view's smaller side
const pillars = [-0.95, -0.4, 0.15];
const guides = 12;
const spread = 0.06;

// a hull lit from the upper left, as the planets are, across part of the view
function hull(ctx: CanvasRenderingContext2D, from: number, to: number, light = "#b9bfc7", dark = "#2b2f35"): CanvasGradient {
	const shade = ctx.createLinearGradient(from, 0, to, 0);
	shade.addColorStop(0, light);
	shade.addColorStop(1, dark);
	return shade;
}

// a row of lit windows between two points across, at a height, some of them dark
function windows(ctx: CanvasRenderingContext2D, from: number, to: number, y: number, count: number, size: number, colour = "rgba(255, 228, 160, 0.9)"): void {
	const w = Math.max(1, size * 1.6),
			h = Math.max(1, size);
	ctx.fillStyle = colour;
	for (let i = 0; i < count; i++) {
		if ((i * 7 + Math.round(y)) % 5) {
			ctx.fillRect(from + (to - from) * (i + 0.5) / count - w / 2, y - h / 2, w, h);
		}
	}
}

// a running light, red to port and green to starboard, slowly pulsing
function running(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, time: number): void {
	glow(ctx, x, y, r * (0.8 + 0.2 * Math.sin(time * 2)), [[0, "rgba(255, 255, 255, 0.9)"], [0.25, `rgba(${colour}, 0.8)`], [1, `rgba(${colour}, 0)`]]);
}

// a mast: a thin line up or down from a point
function mast(ctx: CanvasRenderingContext2D, x: number, from: number, to: number, width: number, colour = "#8a9098"): void {
	ctx.strokeStyle = colour;
	ctx.lineWidth = Math.max(1, width);
	ctx.beginPath();
	ctx.moveTo(x, from);
	ctx.lineTo(x, to);
	ctx.stroke();
}

// the Spacedock type, as at Earth: a great domed head with rows of windows round its rim, on a long stem with a ring of offices, and a
// small bulb at its foot with a mast below and a spire above
function spacedock(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	mast(ctx, 0, s * 1.15, s * 1.65, s * 0.03);
	mast(ctx, 0, -s * 0.95, -s * 1.3, s * 0.04);
	ctx.fillStyle = hull(ctx, -s * 0.18, s * 0.18);
	ctx.fillRect(-s * 0.15, -s * 0.2, s * 0.3, s * 1.15);
	ctx.fillStyle = hull(ctx, -s * 0.32, s * 0.32);
	ctx.beginPath();
	ctx.ellipse(0, s * 0.47, s * 0.32, s * 0.06, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillRect(-s * 0.32, s * 0.35, s * 0.64, s * 0.12);
	ctx.beginPath();
	ctx.ellipse(0, s * 0.35, s * 0.32, s * 0.06, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(0, s * 1.0, s * 0.34, s * 0.18, 0, 0, Math.PI * 2);
	ctx.fill();

	// the head: its underside, the band of its rim, and its dome, with the panels of the great doors across the dome
	ctx.fillStyle = hull(ctx, -s, s, "#8f959d", "#1f2328");
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.32, s, s * 0.34, 0, 0, Math.PI);
	ctx.fill();
	ctx.fillStyle = hull(ctx, -s, s);
	ctx.fillRect(-s, -s * 0.57, s * 2, s * 0.26);
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.57, s, s * 0.42, 0, Math.PI, Math.PI * 2);
	ctx.fill();
	const sheen = ctx.createRadialGradient(-s * 0.4, -s * 0.85, 0, -s * 0.4, -s * 0.85, s * 0.9);
	sheen.addColorStop(0, "rgba(255, 255, 255, 0.28)");
	sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
	ctx.fillStyle = sheen;
	ctx.fill();
	ctx.strokeStyle = "rgba(20, 24, 30, 0.45)";
	ctx.lineWidth = Math.max(1, s * 0.012);
	for (let k = 1; k <= 3; k++) {
		ctx.beginPath();
		ctx.ellipse(0, -s * 0.57, s * k / 4, s * 0.42, 0, Math.PI, Math.PI * 2);
		ctx.stroke();
	}
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.57, s * 0.97, s * 0.2, 0, Math.PI, Math.PI * 2);
	ctx.stroke();

	// windows round the rim, the underside and the stem, and the running lights at each side of the rim
	[-0.52, -0.44, -0.36].forEach(row => windows(ctx, -s * 0.95, s * 0.95, s * row, 30, s * 0.018));
	windows(ctx, -s * 0.8, s * 0.8, -s * 0.18, 22, s * 0.016);
	windows(ctx, -s * 0.5, s * 0.5, -s * 0.06, 14, s * 0.016);
	windows(ctx, -s * 0.28, s * 0.28, s * 0.41, 8, s * 0.016);
	for (let row = 0; row < 6; row++) {
		windows(ctx, -s * 0.1, s * 0.1, s * (0.05 + row * 0.05), 3, s * 0.012);
	}
	running(ctx, -s, -s * 0.44, s * 0.08, "255, 60, 50", time);
	running(ctx, s, -s * 0.44, s * 0.08, "60, 255, 120", time);
	flasher(ctx, 0, -s * 1.3, s * 0.2, time, 1.5);
	flasher(ctx, 0, s * 1.65, s * 0.15, time + 0.75, 1.5);
}

// one side of a drydock's frame: its top and bottom girders, with ribs between them and bracing across each bay of it
function frameSide(ctx: CanvasRenderingContext2D, s: number, colour: string): void {
	ctx.strokeStyle = colour;
	ctx.lineWidth = Math.max(1, s * 0.05);
	ctx.strokeRect(-s * 1.3, -s * 0.42, s * 2.6, s * 0.84);
	ctx.lineWidth = Math.max(1, s * 0.035);
	ctx.beginPath();
	for (let k = 0; k < 7; k++) {
		const x = -s * 1.3 + s * 2.6 * k / 7;
		ctx.moveTo(x, -s * 0.42);
		ctx.lineTo(x, s * 0.42);
		ctx.moveTo(x, -s * 0.42);
		ctx.lineTo(x + s * 2.6 / 7, s * 0.42);
	}
	ctx.stroke();
}

// a drydock, as at Utopia Planitia: an open frame of girders a ship is built or repaired in, with work lights along it and an office
// block on top
function drydock(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	ctx.save();
	ctx.translate(s * 0.22, -s * 0.18);
	ctx.scale(0.92, 0.92);
	frameSide(ctx, s, "#4c535c");
	ctx.restore();
	ctx.strokeStyle = "#5c636c";
	ctx.lineWidth = Math.max(1, s * 0.03);
	ctx.beginPath();
	for (let k = 0; k <= 7; k++) {
		const x = -s * 1.3 + s * 2.6 * k / 7;
		[-0.42, 0.42].forEach(y => {
			ctx.moveTo(x, s * y);
			ctx.lineTo(s * 0.22 + x * 0.92, -s * 0.18 + s * y * 0.92);
		});
	}
	ctx.stroke();
	frameSide(ctx, s, "#9aa2ab");
	ctx.fillStyle = hull(ctx, -s * 0.3, s * 0.3);
	ctx.fillRect(-s * 0.3, -s * 0.72, s * 0.6, s * 0.3);
	windows(ctx, -s * 0.26, s * 0.26, -s * 0.62, 9, s * 0.02);
	windows(ctx, -s * 0.26, s * 0.26, -s * 0.52, 9, s * 0.02);
	ctx.globalCompositeOperation = "lighter";
	for (let k = 0; k <= 7; k++) {
		const x = -s * 1.3 + s * 2.6 * k / 7;
		glow(ctx, x, -s * 0.38, s * 0.12, [[0, "rgba(255, 245, 210, 0.8)"], [1, "rgba(255, 220, 150, 0)"]]);
		glow(ctx, x, s * 0.38, s * 0.12, [[0, "rgba(255, 245, 210, 0.6)"], [1, "rgba(255, 220, 150, 0)"]]);
	}
	ctx.globalCompositeOperation = "source-over";
	flasher(ctx, -s * 1.3, -s * 0.42, s * 0.15, time, 2);
	flasher(ctx, s * 1.3, -s * 0.42, s * 0.15, time + 1, 2);
}

// the Regula type, a science station: a tall core with long pods out to each side at two levels, an observatory dome on one of them,
// and a mast on top
function regula(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	mast(ctx, 0, -s * 0.8, -s * 1.45, s * 0.04);
	mast(ctx, 0, s * 0.8, s * 1.2, s * 0.03);
	ctx.strokeStyle = "#8a9098";
	ctx.lineWidth = Math.max(1, s * 0.025);
	ctx.beginPath();
	ctx.moveTo(-s * 0.2, -s * 1.1);
	ctx.lineTo(s * 0.2, -s * 1.1);
	ctx.moveTo(-s * 0.12, -s * 1.28);
	ctx.lineTo(s * 0.12, -s * 1.28);
	ctx.stroke();
	[-0.38, 0.32].forEach((level, i) => [-1, 1].forEach(side => {
		const x = side * s * (i ? 0.55 : 0.62);
		ctx.fillStyle = hull(ctx, -s * 0.2, s * 0.2);
		ctx.fillRect(Math.min(0, side) * s * 0.3, s * (level - 0.04), s * 0.3, s * 0.08);
		ctx.fillStyle = hull(ctx, x - s * 0.32, x + s * 0.32);
		ctx.beginPath();
		ctx.roundRect(x - s * 0.32, s * (level - 0.13), s * 0.64, s * 0.26, s * 0.13);
		ctx.fill();
		windows(ctx, x - s * 0.26, x + s * 0.26, s * level, 10, s * 0.018);
	}));
	const dome = ctx.createRadialGradient(-s * 0.66, -s * 0.58, 0, -s * 0.62, -s * 0.52, s * 0.16);
	dome.addColorStop(0, "#cfe4ff");
	dome.addColorStop(1, "#33506e");
	ctx.fillStyle = dome;
	ctx.beginPath();
	ctx.ellipse(-s * 0.62, -s * 0.5, s * 0.15, s * 0.13, 0, Math.PI, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = hull(ctx, -s * 0.16, s * 0.16);
	ctx.fillRect(-s * 0.14, -s * 0.8, s * 0.28, s * 1.6);
	ctx.beginPath();
	ctx.moveTo(-s * 0.14, s * 0.8);
	ctx.lineTo(s * 0.14, s * 0.8);
	ctx.lineTo(0, s * 0.95);
	ctx.fill();
	for (let row = 0; row < 12; row++) {
		windows(ctx, -s * 0.09, s * 0.09, s * (-0.7 + row * 0.12), 3, s * 0.014);
	}
	flasher(ctx, 0, -s * 1.45, s * 0.18, time, 1.8);
}

// the Deep Space Station type, as K-7: a central core with a domed top and a shuttlebay at its foot, and three long arms out to pods,
// slowly turning
function deepSpace(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	const arms = [0, 1, 2].map(k => time * 0.05 + k * Math.PI * 2 / 3),
			pod = (angle: number) => {
				const x = Math.cos(angle) * s * 1.05,
						y = Math.sin(angle) * s * 0.26,
						scale = 1 + Math.sin(angle) * 0.12;
				ctx.fillStyle = hull(ctx, -s * 0.2, s * 0.2);
				ctx.strokeStyle = hull(ctx, -s * 1.05, s * 1.05, "#a6acb4", "#3a3e44");
				ctx.lineWidth = Math.max(1, s * 0.12 * scale);
				ctx.beginPath();
				ctx.moveTo(0, 0);
				ctx.lineTo(x, y);
				ctx.stroke();
				ctx.fillStyle = hull(ctx, x - s * 0.18 * scale, x + s * 0.18 * scale);
				ctx.beginPath();
				ctx.roundRect(x - s * 0.18 * scale, y - s * 0.28 * scale, s * 0.36 * scale, s * 0.56 * scale, s * 0.1 * scale);
				ctx.fill();
				for (let row = 0; row < 3; row++) {
					windows(ctx, x - s * 0.12 * scale, x + s * 0.12 * scale, y + s * (row - 1) * 0.14 * scale, 4, s * 0.016);
				}
			};
	arms.filter(angle => Math.sin(angle) < 0).forEach(pod);
	ctx.fillStyle = hull(ctx, -s * 0.24, s * 0.24);
	ctx.fillRect(-s * 0.22, -s * 0.5, s * 0.44, s * 1.0);
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.5, s * 0.22, s * 0.18, 0, Math.PI, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.moveTo(-s * 0.22, s * 0.5);
	ctx.lineTo(s * 0.22, s * 0.5);
	ctx.lineTo(s * 0.1, s * 0.78);
	ctx.lineTo(-s * 0.1, s * 0.78);
	ctx.fill();
	for (let row = 0; row < 6; row++) {
		windows(ctx, -s * 0.18, s * 0.18, s * (-0.4 + row * 0.16), 6, s * 0.016);
	}
	ctx.fillStyle = "rgba(255, 220, 150, 0.7)";
	ctx.fillRect(-s * 0.06, s * 0.74, s * 0.12, s * 0.04);
	arms.filter(angle => Math.sin(angle) >= 0).forEach(pod);
	mast(ctx, 0, -s * 0.68, -s * 1.05, s * 0.03);
	flasher(ctx, 0, -s * 1.05, s * 0.16, time, 1.6);
}

// a saucer, lit from the upper left, with a row of windows round its rim
function saucer(ctx: CanvasRenderingContext2D, y: number, rx: number, s: number): void {
	ctx.fillStyle = hull(ctx, -rx, rx, "#7f858d", "#1f2328");
	ctx.beginPath();
	ctx.ellipse(0, y, rx, rx * 0.24, 0, 0, Math.PI);
	ctx.fill();
	ctx.fillStyle = hull(ctx, -rx, rx);
	ctx.beginPath();
	ctx.ellipse(0, y, rx, rx * 0.2, 0, Math.PI, Math.PI * 2);
	ctx.fill();
	windows(ctx, -rx * 0.92, rx * 0.92, y + rx * 0.03, Math.round(rx / s * 24), s * 0.016);
}

// Jupiter Station: saucers stacked on a spine, the lower ones smaller, with antennae reaching down from its foot
function jupiter(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	[-0.22, 0, 0.22].forEach(x => mast(ctx, x * s, s * 0.6, s * (1.5 - Math.abs(x)), s * 0.025));
	ctx.fillStyle = hull(ctx, -s * 0.12, s * 0.12);
	ctx.fillRect(-s * 0.1, -s * 1.05, s * 0.2, s * 1.7);
	saucer(ctx, -s * 0.72, s * 1.0, s);
	saucer(ctx, -s * 0.18, s * 0.82, s);
	saucer(ctx, s * 0.36, s * 0.64, s);
	ctx.fillStyle = hull(ctx, -s * 0.2, s * 0.2);
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.88, s * 0.2, s * 0.12, 0, Math.PI, Math.PI * 2);
	ctx.fill();
	running(ctx, -s, -s * 0.72, s * 0.07, "255, 60, 50", time);
	running(ctx, s, -s * 0.72, s * 0.07, "60, 255, 120", time);
	flasher(ctx, 0, -s * 1.05, s * 0.16, time, 1.5);
}

// a ring station, as Deep Space 9: a central core, an inner ring and a docking ring joined to it by bridges, and docking pylons curving
// up and down from the docking ring, slowly turning, in a rust brown hull
function ring(ctx: CanvasRenderingContext2D, s: number, time: number): void {
	const turn = time * 0.03,
			light = "#b4a28a",
			dark = "#30281f",
			at = (angle: number, rx: number, ry: number) => ({ x: Math.cos(angle) * rx, y: Math.sin(angle) * ry }),
			arc = (rx: number, ry: number, width: number, front: boolean) => {
				ctx.strokeStyle = hull(ctx, -rx, rx, light, dark);
				ctx.lineWidth = Math.max(1, width);
				ctx.beginPath();
				ctx.ellipse(0, 0, rx, ry, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
				ctx.stroke();
			},
			pylons = (front: boolean) => [0, 1, 2].map(k => turn + k * Math.PI * 2 / 3 + Math.PI / 3).filter(angle => Math.sin(angle) >= 0 === front).forEach(angle => {
				const base = at(angle, s * 1.25, s * 0.3);
				ctx.strokeStyle = hull(ctx, -s * 1.25, s * 1.25, light, dark);
				ctx.lineWidth = Math.max(1, s * 0.07);
				[-1, 1].forEach(way => {
					ctx.beginPath();
					ctx.moveTo(base.x, base.y);
					ctx.quadraticCurveTo(base.x * 1.15, base.y + way * s * 0.6, base.x * 0.7, base.y + way * s * 1.05);
					ctx.stroke();
				});
			}),
			bridges = (front: boolean) => [0, 1, 2].map(k => turn + k * Math.PI * 2 / 3).filter(angle => Math.sin(angle) >= 0 === front).forEach(angle => {
				const inner = at(angle, s * 0.66, s * 0.16),
						outer = at(angle, s * 1.25, s * 0.3);
				ctx.strokeStyle = hull(ctx, -s * 1.25, s * 1.25, light, dark);
				ctx.lineWidth = Math.max(1, s * 0.05);
				ctx.beginPath();
				ctx.moveTo(inner.x, inner.y);
				ctx.lineTo(outer.x, outer.y);
				ctx.stroke();
			});
	pylons(false);
	arc(s * 1.25, s * 0.3, s * 0.12, false);
	bridges(false);
	arc(s * 0.66, s * 0.16, s * 0.1, false);
	ctx.fillStyle = hull(ctx, -s * 0.3, s * 0.3, light, dark);
	ctx.beginPath();
	ctx.ellipse(0, -s * 0.28, s * 0.22, s * 0.08, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillRect(-s * 0.22, -s * 0.28, s * 0.44, s * 0.5);
	ctx.beginPath();
	ctx.ellipse(0, 0, s * 0.36, s * 0.1, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.moveTo(-s * 0.22, s * 0.22);
	ctx.lineTo(s * 0.22, s * 0.22);
	ctx.lineTo(s * 0.06, s * 0.62);
	ctx.lineTo(-s * 0.06, s * 0.62);
	ctx.fill();
	windows(ctx, -s * 0.3, s * 0.3, s * 0.02, 12, s * 0.016, "rgba(255, 200, 120, 0.9)");
	windows(ctx, -s * 0.18, s * 0.18, -s * 0.12, 7, s * 0.014, "rgba(255, 200, 120, 0.9)");
	arc(s * 0.66, s * 0.16, s * 0.1, true);
	bridges(true);
	arc(s * 1.25, s * 0.3, s * 0.12, true);
	pylons(true);
	flasher(ctx, 0, s * 0.62, s * 0.14, time, 1.7);
}

// how each look of station is drawn
const looks: Record<string, (ctx: CanvasRenderingContext2D, s: number, time: number) => void> = { spacedock, drydock, regula, k7: deepSpace, jupiter, ring };

// a space station, as its look has it, where a pose puts it
export function station({ ctx, size, time }: View, look: string, at: Pose): void {
	const s = size * 0.14 * at.r;
	ctx.save();
	ctx.translate(size * at.x, size * at.y);
	(looks[look] ?? spacedock)(ctx, s, time);
	ctx.restore();
}

// a point of a docking bay, along it from its middle, across it to the right and above it, as the camera sees it
function inBay(bay: Bay, along: number, across: number, up: number): Point {
	return { f: bay.forward + along * bay.along.f + across * bay.across.f, s: bay.side + along * bay.along.s + across * bay.across.s, u: bay.up + up };
}

// the part of a shape in front of the camera, cut where it passes too near
function clip(points: Point[]): Point[] {
	return points.flatMap((point, i) => {
		const next = points[(i + 1) % points.length],
				cut = (nearest - point.f) / (next.f - point.f);
		return [
			...point.f >= nearest ? [point] : [],
			...(point.f >= nearest) !== (next.f >= nearest) ? [{ f: nearest, s: point.s + (next.s - point.s) * cut, u: point.u + (next.u - point.u) * cut }] : []
		];
	});
}

// fill a flat shape in perspective, in what is in front of the camera
function face(ctx: CanvasRenderingContext2D, size: number, points: Point[], fill: string): void {
	const seen = clip(points);
	if (seen.length > 2) {
		ctx.fillStyle = fill;
		ctx.beginPath();
		seen.forEach(point => ctx.lineTo(size * point.s / point.f, -size * point.u / point.f));
		ctx.closePath();
		ctx.fill();
	}
}

// a box lined up with a bay, between two points along it, across it and up, with the faces of it turned towards the camera, the top
// and bottom in their own colour
function box(ctx: CanvasRenderingContext2D, size: number, bay: Bay, along: [number, number], across: [number, number], up: [number, number], sides: string, ends: string): void {
	const corner = (a: number, c: number, u: number) => inBay(bay, along[a], across[c], up[u]),
			facing = (point: Point, normal: Point) => point.f * normal.f + point.s * normal.s + point.u * normal.u < 0,
			alongWay = { f: bay.along.f, s: bay.along.s, u: 0 },
			acrossWay = { f: bay.across.f, s: bay.across.s, u: 0 },
			upWay = { f: 0, s: 0, u: 1 },
			flip = (normal: Point) => ({ f: -normal.f, s: -normal.s, u: -normal.u });
	[
		{ points: [corner(0, 0, 0), corner(0, 1, 0), corner(0, 1, 1), corner(0, 0, 1)], normal: flip(alongWay), fill: sides },
		{ points: [corner(1, 0, 0), corner(1, 1, 0), corner(1, 1, 1), corner(1, 0, 1)], normal: alongWay, fill: sides },
		{ points: [corner(0, 0, 0), corner(1, 0, 0), corner(1, 0, 1), corner(0, 0, 1)], normal: flip(acrossWay), fill: sides },
		{ points: [corner(0, 1, 0), corner(1, 1, 0), corner(1, 1, 1), corner(0, 1, 1)], normal: acrossWay, fill: sides },
		{ points: [corner(0, 0, 0), corner(1, 0, 0), corner(1, 1, 0), corner(0, 1, 0)], normal: flip(upWay), fill: ends },
		{ points: [corner(0, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(0, 1, 1)], normal: upWay, fill: ends }
	].filter(side => facing(side.points[0], side.normal)).forEach(side => face(ctx, size, side.points, side.fill));
}

// a light in a bay, as big as it looks from where the camera is, though never spreading too far
function lamp(ctx: CanvasRenderingContext2D, size: number, point: Point, radius: number, colour: string, bright: number): void {
	if (point.f > nearest) {
		glow(ctx, size * point.s / point.f, -size * point.u / point.f, Math.min(size * spread, size * radius / point.f), [[0, `rgba(255, 255, 255, ${bright})`], [0.25, `rgba(${colour}, ${bright * 0.8})`], [1, `rgba(${colour}, 0)`]]);
	}
}

// a strut from one point to another, as wide as it looks from where the camera is
function beam(ctx: CanvasRenderingContext2D, size: number, from: Point, to: Point, colour: string): void {
	const seen = clip([from, to]);
	if (seen.length === 2) {
		ctx.strokeStyle = colour;
		ctx.lineWidth = Math.max(1, size * strut * 2 / (seen[0].f + seen[1].f));
		ctx.beginPath();
		ctx.moveTo(size * seen[0].s / seen[0].f, -size * seen[0].u / seen[0].f);
		ctx.lineTo(size * seen[1].s / seen[1].f, -size * seen[1].u / seen[1].f);
		ctx.stroke();
	}
}

// a station's docking bay: its bulkheads above and below, with girders across them, the pillars down its sides, the struts joining it
// to its station, its floodlights, and the guide lights down the middle of its deck running in towards the berth, each lit in turn
export function bay({ ctx, size, time }: View, shape: Bay): void {
	const half = bayLength / 2,
			wide = bayWidth / 2,
			high = bayHeight / 2;
	ctx.save();
	box(ctx, size, shape, [-half, half], [-wide, wide], [high, high + bulkhead], "#6a717a", "#3c4249");
	box(ctx, size, shape, [-half, half], [-wide, wide], [-high - bulkhead, -high], "#6a717a", "#4a5058");
	for (let k = 0; k <= 10; k++) {
		const along = -half + bayLength * k / 10;
		face(ctx, size, [inBay(shape, along - pillar / 2, -wide, high - 0.00002), inBay(shape, along + pillar / 2, -wide, high - 0.00002), inBay(shape, along + pillar / 2, wide, high - 0.00002), inBay(shape, along - pillar / 2, wide, high - 0.00002)], "#252a30");
		face(ctx, size, [inBay(shape, along - pillar / 2, -wide, -high + 0.00002), inBay(shape, along + pillar / 2, -wide, -high + 0.00002), inBay(shape, along + pillar / 2, wide, -high + 0.00002), inBay(shape, along - pillar / 2, wide, -high + 0.00002)], "#30353b");
	}
	[-1, 1].forEach(side => [high - 0.00002, -high + 0.00002].forEach(up => face(ctx, size, [inBay(shape, -half, side * wide * 0.55 - pillar / 2, up), inBay(shape, half, side * wide * 0.55 - pillar / 2, up), inBay(shape, half, side * wide * 0.55 + pillar / 2, up), inBay(shape, -half, side * wide * 0.55 + pillar / 2, up)], "#2a2f35")));
	[-1, 1].forEach(side => face(ctx, size, [inBay(shape, -half, side * wide, high + bulkhead * 0.35), inBay(shape, half, side * wide, high + bulkhead * 0.35), inBay(shape, half, side * wide, high + bulkhead * 0.65), inBay(shape, -half, side * wide, high + bulkhead * 0.65)], "#b8503c"));

	// the struts to the station, then the pillars, the furthest first
	const station = shape.station,
			reach = (along: number, across: number, up: number) => inBay(shape, along, across, up);
	[high * 0.6, -high * 0.6].forEach(up => {
		beam(ctx, size, reach(half * 0.4, wide, up), reach(station.along - 0.006, station.across - 0.004, up), "#7a818a");
		beam(ctx, size, reach(half, wide, up), reach(station.along - 0.002, station.across - 0.006, up), "#7a818a");
	});
	for (let k = 0; k < 6; k++) {
		const from = reach(half * 0.4 + (station.along - 0.006 - half * 0.4) * k / 6, wide + (station.across - 0.004 - wide) * k / 6, high * 0.6),
				to = reach(half * 0.4 + (station.along - 0.006 - half * 0.4) * (k + 1) / 6, wide + (station.across - 0.004 - wide) * (k + 1) / 6, -high * 0.6);
		beam(ctx, size, from, to, "#5e656d");
	}
	pillars.flatMap(along => [-1, 1].map(side => ({ along: along * (half - pillar), across: side * (wide - pillar) })))
		.map(spot => ({ ...spot, f: inBay(shape, spot.along, spot.across, 0).f }))
		.sort((a, b) => b.f - a.f)
		.forEach(spot => box(ctx, size, shape, [spot.along - pillar / 2, spot.along + pillar / 2], [spot.across - pillar / 2, spot.across + pillar / 2], [-high, high], "#7d848d", "#7d848d"));

	// floodlights at the top and foot of each pillar, shining in, and the guide lights, each lit in turn towards the berth
	ctx.globalCompositeOperation = "lighter";
	pillars.forEach(along => [-1, 1].forEach(side => [high, -high].forEach(up => lamp(ctx, size, inBay(shape, along * (half - pillar), side * (wide - pillar * 2.5), up * 0.85), 0.0006, "255, 236, 190", 0.45))));
	for (let k = 0; k < guides; k++) {
		const along = -half + bayLength * (k + 0.5) / guides,
				lit = ((time * 4 - k) % guides + guides) % guides < 1.5;
		lamp(ctx, size, inBay(shape, along, 0, -high + 0.00004), lit ? 0.0005 : 0.00025, lit ? "120, 200, 255" : "80, 140, 255", lit ? 0.95 : 0.35);
	}
	ctx.restore();
}

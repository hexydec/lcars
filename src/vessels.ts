import { glow, panels, type Pose, type View } from "./bodies.ts";

// the vessels the main viewer draws, by how each looks, where a pose puts it, with the beams of its weapon as it fires on the ship, the
// ship's phasers and torpedoes as they hit it, and its explosion as it is destroyed

// a vessel's part in a fight, in seconds on the frames' clock: the colour of its weapon's beam, when it last fired at the ship and when
// the ship last hit it and with which weapon, and when it was destroyed, or null for never
export type Combat = { beam: string; fired: number | null; struck: number | null; weapon: "phaser" | "torpedo" | null; destroyed: number | null };

// how long a beam shows, a torpedo takes to reach its target, its flash shows, and an explosion lasts, in seconds
const beamFor = 0.7;
const torpedoFor = 0.5;
const flashFor = 0.3;
const blastFor = 1.5;

// how long a destroyed vessel is still drawn as the explosion begins, in seconds
const breaksUp = 0.25;

// where the ship is, as its weapons fire and are fired on: below the view, as a share of the smaller side from the centre
const below = 0.7;

// a Borg cube: a turning cube, its faces lit by how squarely they face the light, with a grid of machinery and its lights over them
function cube({ ctx, size, time }: View, at: Pose): void {
	const s = at.r * size,
			cx = at.x * size,
			cy = at.y * size,
			ay = time * 0.12 + 0.6,
			ax = 0.38;

	// the corners turned and seen in perspective
	const corners = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => {
		const x1 = x * Math.cos(ay) + z * Math.sin(ay),
				z1 = -x * Math.sin(ay) + z * Math.cos(ay),
				y1 = y * Math.cos(ax) - z1 * Math.sin(ax),
				z2 = y * Math.sin(ax) + z1 * Math.cos(ax),
				p = 4 / (4 + z2);
		return { x: cx + x1 * s * p, y: cy + y1 * s * p, z: z2 };
	});
	const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0], [3, 2, 6, 7]];

	// the faces turned towards the viewer
	ctx.save();
	ctx.shadowColor = "rgba(80, 255, 120, 0.5)";
	ctx.shadowBlur = s * 0.4;
	faces.forEach((face, f) => {
		const [a, b, , d] = face.map(i => corners[i]),
				normal = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
		if (normal > 0) {
			const point = (u: number, v: number) => {
				const [p0, p1, p2, p3] = face.map(i => corners[i]),
						top = { x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u },
						bottom = { x: p3.x + (p2.x - p3.x) * u, y: p3.y + (p2.y - p3.y) * u };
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
				const from = point(k / 8, 0),
						to = point(k / 8, 1),
						left = point(0, k / 8),
						right = point(1, k / 8);
				ctx.beginPath();
				ctx.moveTo(from.x, from.y);
				ctx.lineTo(to.x, to.y);
				ctx.moveTo(left.x, left.y);
				ctx.lineTo(right.x, right.y);
				ctx.stroke();
			}
			panels.forEach(panel => {
				const spot = point(panel.u, panel.v);
				ctx.fillStyle = `rgba(110, 255, 150, ${0.45 + 0.4 * Math.sin(time * 2 + panel.phase + f)})`;
				ctx.fillRect(spot.x, spot.y, Math.max(1, s * 0.025), Math.max(1, s * 0.025));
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
}

// a courier: a small grey hull between two nacelles, their fronts glowing red and their sides blue
function courier({ ctx, size, time }: View, at: Pose): void {
	const s = at.r * size,
			cx = at.x * size,
			cy = at.y * size;
	ctx.save();
	ctx.fillStyle = "#9aa0aa";
	ctx.beginPath();
	ctx.ellipse(cx, cy, s, s * 0.35, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = "#6b717c";
	[-1, 1].forEach(side => {
		ctx.fillRect(cx + side * s * 0.9 - s * 0.15, cy + s * 0.15, s * 0.3, s * 0.5);
		glow(ctx, cx + side * s * 0.9, cy + s * 0.4, s * 0.35, [[0, `rgba(120, 180, 255, ${0.6 + 0.2 * Math.sin(time * 3)})`], [1, "rgba(80, 140, 255, 0)"]]);
		glow(ctx, cx + side * s * 0.9, cy + s * 0.15, s * 0.15, [[0, "rgba(255, 90, 60, 0.9)"], [1, "rgba(255, 60, 30, 0)"]]);
	});
	ctx.restore();
}

// the looks by name, as the vessels list gives them
const looks: Record<string, (view: View, at: Pose) => void> = { cube, courier };

// a beam from one point to another, fading as it ages, in a colour given as its red, green and blue
function beam(ctx: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, colour: string, width: number, age: number): void {
	ctx.save();
	ctx.globalCompositeOperation = "lighter";
	ctx.strokeStyle = `rgba(${colour}, ${0.9 * (1 - age / beamFor)})`;
	ctx.lineWidth = width;
	ctx.shadowColor = `rgb(${colour})`;
	ctx.shadowBlur = width * 2.5;
	ctx.beginPath();
	ctx.moveTo(from.x, from.y);
	ctx.lineTo(to.x, to.y);
	ctx.stroke();
	ctx.restore();
}

// a vessel by its look, until it breaks up as it is destroyed, then its weapon's beam reaching out to the ship as it fires, the ship's
// phasers or a torpedo striking it, and its explosion
export function vessel(view: View, look: string, at: Pose, combat: Combat): void {
	const { ctx, size, time } = view,
			centre = { x: at.x * size, y: at.y * size },
			fired = combat.fired === null ? Infinity : time - combat.fired,
			struck = combat.struck === null ? Infinity : time - combat.struck,
			blast = combat.destroyed === null ? Infinity : time - combat.destroyed;
	if (blast > breaksUp) {
		looks[look]?.(view, at);
	}
	if (fired >= 0 && fired < beamFor) {
		beam(ctx, centre, { x: size * 0.1, y: size * below }, combat.beam, size * 0.012, fired);
	}
	if (combat.weapon === "phaser" && struck >= 0 && struck < beamFor) {
		beam(ctx, { x: -size * 0.12, y: size * below }, centre, "255, 150, 50", size * 0.008, struck);
	}

	// a torpedo rising from the ship to the vessel, then flashing as it strikes
	if (combat.weapon === "torpedo" && struck >= 0 && struck < torpedoFor) {
		const done = struck / torpedoFor;
		glow(ctx, centre.x * done, size * below + (centre.y - size * below) * done, size * 0.02 * (1 - done * 0.7), [[0, "rgba(255, 230, 200, 1)"], [0.3, "rgba(255, 90, 40, 0.9)"], [1, "rgba(255, 40, 20, 0)"]]);
	} else if (combat.weapon === "torpedo" && struck >= torpedoFor && struck < torpedoFor + flashFor) {
		glow(ctx, centre.x, centre.y, Math.max(at.r * size, size * 0.01) * 1.5, [[0, `rgba(255, 220, 180, ${1 - (struck - torpedoFor) / flashFor})`], [1, "rgba(255, 80, 30, 0)"]]);
	}

	// the explosion: a white flash swelling into fire as it fades
	if (blast >= 0 && blast < blastFor) {
		const done = blast / blastFor,
				r = Math.max(at.r * size, size * 0.01) * (1 + done * 3);
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		glow(ctx, centre.x, centre.y, r, [[0, `rgba(255, 255, 240, ${1 - done})`], [0.4, `rgba(255, 160, 60, ${0.8 * (1 - done)})`], [1, "rgba(255, 60, 20, 0)"]]);
		ctx.restore();
	}
}

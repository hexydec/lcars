import { flasher, glow, panels, seeded, type View } from "./bodies.ts";

// the layers of a mission's scenes, drawn on the main viewer over the ship's own view of where navigation has it, such as
// "borg-ship+beacon"; what the ship can go to is drawn from the star chart, so a scene only has what a mission adds

// how long the Borg ship takes to close in, in seconds, and how many times further off it starts than it stops
const cubeCloses = 40;
const cubeFrom = 12;

// the Borg ship: a turning cube that closes in over its first forty seconds, growing slowly while it is far off, then braking to a stop
// close by, with a cutting beam when it hits
function cube(view: View): void {
	const { ctx, size, time, since } = view;
	const closed = 1 - (1 - Math.min(1, since / cubeCloses)) ** 2;
	const s = size * 0.24 / (cubeFrom - (cubeFrom - 1) * closed);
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
	const beam = view.hit;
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

// the layers by name, drawn in the order the scene gives them, with what follows a layer's colon
export const scenes: Record<string, (view: View, arg: string | undefined) => void> = {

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
export const focuses: Record<string, { x: number; y: number }> = {
	"borg-ship": { x: 0, y: -0.04 },
	beacon: { x: -0.34, y: 0.08 }
};

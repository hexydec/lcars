import { flasher, glow, looks, panels, planet, seeded, station, star, type Pose, type View } from "./bodies.ts";

// the layers of a mission's scenes on the main viewer, such as "stars+borg-orbit+borg-ship"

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

// where each planet, station and star sits in a mission's scene
const poses: Record<string, Pose> = {
	planet: { x: 0.2, y: -0.04, r: 0.1 },
	world: { x: -0.22, y: 0.1, r: 0.15 },
	orbit: { x: 0, y: 1.05, r: 0.9 },
	starbase: { x: 0.3, y: 0, r: 1 },
	sun: { x: -0.55, y: -0.36, r: 0.035 }
};

// a planet of the layer's class in its place, or an assimilated one
const body = (place: Pose) => (view: View, arg: string | undefined) => planet(view, view.size * place.x, view.size * place.y, view.size * place.r, looks[arg ?? "M"] ?? looks.M);
const borg = (place: Pose) => (view: View) => planet(view, view.size * place.x, view.size * place.y, view.size * place.r, looks.borg);

// the layers by name, drawn in the order the scene gives them, with what follows a layer's colon, such as a planet's class;
// stars and warp are the field of stars, drawn before the others
export const scenes: Record<string, (view: View, arg: string | undefined) => void> = {
	stars: () => {},
	warp: () => {},
	starbase: view => station(view, poses.starbase),

	// a distant planet, the same seen from orbit filling the lower part of the view, a system's main planet, nearer and to the left,
	// and its star in the corner above
	planet: body(poses.planet),
	"borg-planet": borg(poses.planet),
	orbit: body(poses.orbit),
	"borg-orbit": borg(poses.orbit),
	world: body(poses.world),
	sun: (view, arg) => star(view, arg, poses.sun),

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
export const focuses: Record<string, { x: number; y: number }> = {
	starbase: { x: 0.3, y: 0 },
	planet: { x: 0.2, y: -0.04 },
	"borg-planet": { x: 0.2, y: -0.04 },
	world: { x: -0.22, y: 0.1 },
	anomaly: { x: 0, y: 0 },
	wormhole: { x: 0, y: 0 },
	"borg-ship": { x: 0, y: -0.04 },
	beacon: { x: -0.34, y: 0.08 }
};

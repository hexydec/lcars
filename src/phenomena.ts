import { glow, seeded, type Pose, type View } from "./bodies.ts";

// the phenomena the main viewer draws, by how each looks: from afar, where a pose puts it, and around the ship as it is engulfed

// the colours of an ion storm's clouds
const storms = ["rgba(90, 110, 230, 0.3)", "rgba(150, 90, 210, 0.25)"];

// an ion storm from afar: a flattened mass of drifting clouds, lit from within by lightning
function stormCloud({ ctx, size, time }: View, at: Pose): void {
	const r = at.r * size,
			cx = at.x * size,
			cy = at.y * size,
			random = seeded(7),
			slot = Math.floor(time * 2.3),
			strike = seeded(slot + 1);
	ctx.save();
	ctx.globalCompositeOperation = "lighter";
	for (let i = 0; i < 14; i++) {
		const angle = random() * Math.PI * 2 + time * 0.03 * (i % 2 ? 1 : -1),
				reach = Math.sqrt(random()) * r * 0.6;
		glow(ctx, cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach * 0.6, r * (0.35 + random() * 0.3), [[0, storms[i % 2]], [1, "rgba(0, 0, 0, 0)"]]);
	}

	// lightning flickering somewhere in the clouds
	if (strike() < 0.5 && time * 2.3 - slot < 0.15) {
		glow(ctx, cx + (strike() - 0.5) * r, cy + (strike() - 0.5) * r * 0.6, r * 0.4, [[0, "rgba(200, 215, 255, 0.5)"], [1, "rgba(0, 0, 0, 0)"]]);
	}
	ctx.restore();
}

// inside an ion storm: drifting clouds all around, lit by bolts of lightning
function stormInside({ ctx, size, time }: View): void {
	const slot = Math.floor(time * 1.7),
			strike = seeded(slot);
	ctx.save();
	ctx.globalCompositeOperation = "lighter";
	for (let i = 0; i < 8; i++) {
		const x = Math.sin(time * 0.05 * (i + 1) + i * 2) * size * 0.6,
				y = Math.cos(time * 0.04 * (i + 2) + i) * size * 0.35;
		glow(ctx, x, y, size * (0.35 + (i % 3) * 0.1), [[0, storms[i % 2]], [1, "rgba(0, 0, 0, 0)"]]);
	}

	// a bolt of lightning, with the flash it lights the clouds with
	if (strike() < 0.6 && time * 1.7 - slot < 0.2) {
		let x = (strike() - 0.5) * size * 1.4,
				y = -size * 0.5;
		ctx.fillStyle = "rgba(180, 200, 255, 0.12)";
		ctx.fillRect(-size * 2, -size * 2, size * 4, size * 4);
		ctx.strokeStyle = "rgba(225, 235, 255, 0.95)";
		ctx.lineWidth = Math.max(1.5, size * 0.004);
		ctx.shadowColor = "rgb(160, 190, 255)";
		ctx.shadowBlur = size * 0.03;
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
}

// each look, drawn from afar and from inside
const looks: Record<string, { far: (view: View, at: Pose) => void; inside: (view: View) => void }> = {
	storm: { far: stormCloud, inside: stormInside }
};

// a phenomenon from afar, by how it looks
export function phenomenon(view: View, look: string, at: Pose): void {
	looks[look]?.far(view, at);
}

// a phenomenon all around the ship, by how it looks
export function engulfed(view: View, look: string): void {
	looks[look]?.inside(view);
}

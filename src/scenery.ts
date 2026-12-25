import { flasher, glow, type View } from "./bodies.ts";

// the layers of a mission's scenes, drawn on the main viewer over the ship's own view of where navigation has it, such as
// "beacon"; what the ship can go to is drawn from the star chart, and vessels and phenomena are drawn where they are in space, so a
// scene only has what a mission adds

// the layers by name, drawn in the order the scene gives them, with what follows a layer's colon
export const scenes: Record<string, (view: View, arg: string | undefined) => void> = {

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
	beacon: { x: -0.34, y: 0.08 }
};

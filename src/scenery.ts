import { beacon, type View } from "./bodies.ts";

// the layers of a mission's scenes, drawn on the main viewer over the ship's own view of where navigation has it, such as
// "beacon"; what the ship can go to is drawn from the star chart, and vessels and phenomena are drawn where they are in space, so a
// scene only has what a mission adds

// the layers by name, drawn in the order the scene gives them, with what follows a layer's colon
export const scenes: Record<string, (view: View, arg: string | undefined) => void> = {

	// a warning beacon left beside whatever it marks
	beacon: view => beacon(view, { x: -0.34, y: 0.1, r: 0.018 })
};

// where each layer's subject sits, as a share of the smaller side from the centre, which magnification brings to the middle
export const focuses: Record<string, { x: number; y: number }> = {
	beacon: { x: -0.34, y: 0.08 }
};

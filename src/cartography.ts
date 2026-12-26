// makes a planet's world map away from the page, as it takes a moment: sent how the world looks, it sends back the map
import { draw, type Terrain } from "./terrain.ts";

addEventListener("message", (event: MessageEvent<Terrain>) => {
	const world = draw(event.data);
	postMessage(world, { transfer: [world.red.buffer, world.green.buffer, world.blue.buffer, world.water.buffer, world.cloud.buffer] });
});

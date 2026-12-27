// a planet's world map made from noise, with its seas, shores, highlands, ice caps and clouds

// how a world is coloured, as red, green and blue, its share of land, and whether it has seas, ice caps and clouds
export type Terrain = {
	seed: number;
	deep: number[];
	shallow: number[];
	low: number[];
	high: number[];
	dry: number[] | null;
	land: number;
	water: boolean;
	caps: boolean;
	clouds: { colour: number[]; cover: number } | null;
};

// a world map's colours, which points are water, and its cloud cover out of 255, by row from the north, then west to east
export type World = { red: Uint8Array; green: Uint8Array; blue: Uint8Array; water: Uint8Array; cloud: Uint8Array; clouded: number[] | null };

// how many points round a map is, and from pole to pole
export const width = 1024,
		height = 512;

// a lattice point's repeatable random value, from 0 to 1
function hash(x: number, y: number, z: number, seed: number): number {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(seed, 2246822519);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// smooth noise at a point in space, from 0 to 1
function noise(x: number, y: number, z: number, seed: number): number {
	const ix = Math.floor(x),
			iy = Math.floor(y),
			iz = Math.floor(z),
			u = ease(0, 1, x - ix),
			v = ease(0, 1, y - iy),
			w = ease(0, 1, z - iz),
			mix = (a: number, b: number, t: number) => a + (b - a) * t;
	return mix(
		mix(mix(hash(ix, iy, iz, seed), hash(ix + 1, iy, iz, seed), u), mix(hash(ix, iy + 1, iz, seed), hash(ix + 1, iy + 1, iz, seed), u), v),
		mix(mix(hash(ix, iy, iz + 1, seed), hash(ix + 1, iy, iz + 1, seed), u), mix(hash(ix, iy + 1, iz + 1, seed), hash(ix + 1, iy + 1, iz + 1, seed), u), v),
		w
	);
}

// noise in layers, each finer and fainter than the last, from 0 to 1
function layered(x: number, y: number, z: number, layers: number, seed: number): number {
	let total = 0,
			strength = 1,
			scale = 1,
			most = 0;
	for (let i = 0; i < layers; i++) {
		total += noise(x * scale, y * scale, z * scale, seed + i * 101) * strength;
		most += strength;
		strength *= 0.5;
		scale *= 2.03;
	}
	return total / most;
}

// how far a value is from one to another, eased, from 0 to 1
function ease(from: number, to: number, value: number): number {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
}

// a colour part of the way to another
function blend(a: number[], b: number[], t: number): number[] {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// the height a share of the heights lie below, from a sample
function level(heights: Float32Array, share: number): number {
	const sample = Float32Array.from({ length: 4096 }, (_, i) => heights[(i * 7919) % heights.length]).sort();
	return sample[Math.min(sample.length - 1, Math.floor(share * sample.length))];
}

// a world's map: heights, wetness and swirling cloud from noise, then coloured as sea, shore, lowland, highland and ice
export function draw(terrain: Terrain): World {
	const points = width * height,
			heights = new Float32Array(points),
			wetness = new Float32Array(points),
			world: World = { red: new Uint8Array(points), green: new Uint8Array(points), blue: new Uint8Array(points), water: new Uint8Array(points), cloud: new Uint8Array(points), clouded: terrain.clouds?.colour ?? null },
			seed = terrain.seed;

	// each point on the sphere, with its heights warped by more noise so the coasts wind
	for (let j = 0; j < height; j++) {
		const lat = (0.5 - (j + 0.5) / height) * Math.PI;
		for (let i = 0; i < width; i++) {
			const lon = (i + 0.5) / width * Math.PI * 2,
					x = Math.cos(lat) * Math.sin(lon),
					y = Math.sin(lat),
					z = Math.cos(lat) * Math.cos(lon),
					warp = layered(x * 1.5 + 5.2, y * 1.5 + 1.3, z * 1.5 + 9.7, 3, seed + 7) - 0.5,
					at = j * width + i;
			heights[at] = layered(x * 1.7 + warp * 1.6, y * 1.7 + warp * 1.6, z * 1.7 - warp * 1.6, 7, seed);
			wetness[at] = layered(x * 2.3 + 3.1, y * 2.3, z * 2.3 - 4.4, 3, seed + 31);
			if (terrain.clouds) {
				const swirl = layered(x * 2 + 11, y * 5, z * 2 - 6, 3, seed + 53) - 0.5;
				world.cloud[at] = Math.round(255 * terrain.clouds.cover * ease(0.5, 0.72, layered(x * 2.6 + swirl * 2.2, y * 6.5 + swirl * 1.5, z * 2.6 - swirl * 2.2, 5, seed + 71)));
			}
		}
	}

	// colour each point by its height above the sea level that leaves the world its share of land
	const sea = level(heights, 1 - terrain.land),
			top = level(heights, 0.999);
	for (let j = 0; j < height; j++) {
		const lat = Math.abs(0.5 - (j + 0.5) / height) * 180;
		for (let i = 0; i < width; i++) {
			const at = j * width + i,
					rise = (heights[at] - sea) / (top - sea),
					ground = terrain.dry ? blend(terrain.low, terrain.dry, ease(0.42, 0.62, 1 - wetness[at])) : terrain.low,
					capped = terrain.caps && lat > 70 + (wetness[at] - 0.5) * 24 + rise * 12;
			let colour: number[];
			if (terrain.water && rise < 0) {
				colour = blend(terrain.shallow, terrain.deep, ease(0, 0.25, -rise));
				world.water[at] = 1;
			} else if (terrain.water) {
				colour = blend(ground, terrain.high, ease(0.25, 0.85, rise));
			} else {
				colour = blend(blend(terrain.shallow, terrain.deep, ease(0, 0.3, -rise)), blend(ground, terrain.high, ease(0.3, 0.9, rise)), ease(-0.04, 0.06, rise));
			}
			if (capped) {
				colour = blend(colour, [232, 240, 248], 0.92);
				world.water[at] = 0;
			}
			world.red[at] = colour[0];
			world.green[at] = colour[1];
			world.blue[at] = colour[2];
		}
	}
	return world;
}

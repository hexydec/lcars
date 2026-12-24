import { context, master } from "./audio.ts";
import { on } from "./events.ts";
import { pace, tunnel } from "./flight.ts";
import type { Drone } from "./hum.ts";

// how far the hum is turned up while the ship is under way, and while the computer is busy with a command, and the roar of a
// wormhole's conduit while the ship is inside it
const levels = { running: 0.3, busy: 0.1, conduit: 0.35 };

// how long the hum takes to rise as the ship engages, to die away as it arrives, and to change as the computer gets busy, in seconds
const rise = 2,
		fall = 3,
		change = 0.5;

// how long the conduit's roar takes to fill as the ship enters a wormhole, and to die away as it comes out, in seconds
const roar = { rise: 0.5, fall: 1.5 };

// how the roar surges and ebbs as the ship passes through: how often, in hertz, and by how much of its level
const surge = { rate: 0.3, depth: 0.3 };

// how much higher the sounds are for each step of pace on the viewscreen, from 0 at impulse to 0.8 at warp 1 and 2.2 at the highest
// warp, and how often they follow the pace, in milliseconds
const bend = 0.2,
		tracking = 100;

let moving = false,
		busy = false,
		inside = false;

// a volume, silent until it is turned up
function volume(output: AudioNode, level = 0): GainNode {
	const node = context.createGain();
	node.gain.value = level;
	node.connect(output);
	return node;
}

// a sound generated as the page opens, which loops all the time, heard only as loud as the volume it plays through
function drone(sound: Drone, output: AudioNode): Promise<AudioBufferSourceNode> {
	return new Promise(resolve => {
		const worker = new Worker(new URL("./hum.ts", import.meta.url), { type: "module" });
		worker.addEventListener("message", (event: MessageEvent<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]>) => {
			const buffer = context.createBuffer(2, event.data[0].length, context.sampleRate),
					source = context.createBufferSource();
			event.data.forEach((channel, index) => buffer.copyToChannel(channel, index));
			source.buffer = buffer;
			source.loop = true;
			source.connect(output);
			source.start();
			worker.terminate();
			resolve(source);
		});
		worker.postMessage({ rate: context.sampleRate, sound });
	});
}

// the hum, heard while the ship is under way, and the conduit's roar, heard inside a wormhole, swelling and ebbing as it goes
const hum = volume(master),
		conduit = volume(master),
		swell = volume(conduit, 1),
		wave = context.createOscillator(),
		depth = context.createGain(),
		sources = Promise.all([drone("hum", hum), drone("conduit", swell)]);
wave.frequency.value = surge.rate;
depth.gain.value = surge.depth;
wave.connect(depth).connect(swell.gain);
wave.start();

// bring the hum to its level for what the ship and the computer are doing, most of the way there in the given seconds
function settle(seconds: number): void {
	hum.gain.setTargetAtTime(moving ? (busy ? levels.busy : levels.running) : 0, context.currentTime, seconds / 3);
}

// the hum is heard on a journey, through a wormhole as on a course
on("ship", event => {
	const under = event.ship.course !== null || event.ship.transit !== null;
	if (moving !== under) {
		moving = under;
		settle(moving ? rise : fall);
	}
});

// the sounds rise as the ship gathers speed and goes to warp, and fall as it drops out, in step with the stars on the viewscreen; the
// conduit's roar fills as the ship enters a wormhole, and dies away once the end of the conduit comes into view
sources.then(playing => setInterval(() => {
	const now = performance.now() / 1000,
			ahead = tunnel(now),
			within = ahead !== null && ahead >= 1,
			rate = 1 + bend * (moving ? pace(now) : 0);
	playing.forEach(source => source.playbackRate.setTargetAtTime(rate, context.currentTime, tracking / 1000));
	if (within !== inside) {
		inside = within;
		conduit.gain.setTargetAtTime(inside ? levels.conduit : 0, context.currentTime, (inside ? roar.rise : roar.fall) / 3);
	}
}, tracking));

// turn the hum down while the computer is busy with a command, and back up after
export function quieten(on: boolean): void {
	busy = on;
	settle(change);
}

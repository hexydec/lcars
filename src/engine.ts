import { context, master } from "./audio.ts";
import { on } from "./events.ts";
import { pace } from "./flight.ts";

// how far the hum is turned up while the ship is under way, and while the computer is busy with a command
const levels = { running: 0.3, busy: 0.1 };

// how long the hum takes to rise as the ship engages, to die away as it arrives, and to change as the computer gets busy, in seconds
const rise = 2;
const fall = 3;
const change = 0.5;

// how much higher the hum is for each step of pace on the viewscreen, from 0 at impulse to 0.8 at warp 1 and 2.2 at the highest
// warp, and how often it follows the pace, in milliseconds
const bend = 0.2;
const tracking = 100;

const volume = context.createGain();
volume.gain.value = 0;
volume.connect(master);

let moving = false;
let busy = false;

// the hum, generated as the page opens, loops all the time, heard only while the ship is under way
const hum = new Promise<AudioBufferSourceNode>(resolve => {
	const worker = new Worker(new URL("./hum.ts", import.meta.url), { type: "module" });
	worker.addEventListener("message", (event: MessageEvent<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]>) => {
		const buffer = context.createBuffer(2, event.data[0].length, context.sampleRate);
		event.data.forEach((channel, index) => buffer.copyToChannel(channel, index));
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.loop = true;
		source.connect(volume);
		source.start();
		worker.terminate();
		resolve(source);
	});
	worker.postMessage(context.sampleRate);
});

// bring the hum to its level for what the ship and the computer are doing, most of the way there in the given seconds
function settle(seconds: number): void {
	volume.gain.setTargetAtTime(moving ? (busy ? levels.busy : levels.running) : 0, context.currentTime, seconds / 3);
}

on("ship", event => {
	if (moving !== (event.ship.course !== null)) {
		moving = event.ship.course !== null;
		settle(moving ? rise : fall);
	}
});

// the hum rises as the ship gathers speed and goes to warp, and falls as it drops out, in step with the stars on the viewscreen
hum.then(source => setInterval(() => {
	source.playbackRate.setTargetAtTime(1 + bend * (moving ? pace(performance.now() / 1000) : 0), context.currentTime, tracking / 1000);
}, tracking));

// turn the hum down while the computer is busy with a command, and back up after
export function quieten(on: boolean): void {
	busy = on;
	settle(change);
}

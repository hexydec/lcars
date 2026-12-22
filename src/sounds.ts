import { context, load, master, play } from "./audio.ts";
import { on } from "./events.ts";

const folder = "/sounds/trekcore/";

// sound effects, each a list of files of which one is picked at random; replace these with your own recordings
const files = {
	received: ["computerbeep_20.mp3", "computerbeep_75.mp3"],
	processing: [
		"computerbeep_29.mp3", "computerbeep_34.mp3", "computerbeep_35.mp3", "computerbeep_39.mp3", "computerbeep_50.mp3",
		"computerbeep_51.mp3", "computerbeep_66.mp3", "computerbeep_67.mp3", "processing.mp3", "processing2.mp3", "processing3.mp3"
	],
	executed: ["input_ok_3_clean.mp3"],
	answer: ["input_ok_2_clean.mp3"],
	denied: ["alert14.mp3", "denybeep1.mp3"],
	warning: ["alarm03.mp3"],
	timer: ["alert09.mp3"],
	incoming: ["computerbeep_42.mp3"],
	transmissionEnd: ["computerbeep_16.mp3"],
	screen: ["scrshow.mp3"],
	yellowAlert: ["voy_redalert_2.mp3"],
	blueAlert: ["voybluealert.mp3"],
	redAlert: ["tng_red_alert3.mp3"],

	// the ship: hits on the hull or the shields, the damage alarm, weapons, warp and other effects
	hullHit: ["smallexplosion1.mp3", "smallexplosion2.mp3", "smallexplosion3.mp3", "console_explo_01.mp3", "console_explo_02.mp3", "console_explo_03.mp3"],
	shieldHit: ["tng_phaser_strike.mp3", "force_field_hit.mp3", "shield_sizzle.mp3"],
	damageAlarm: ["damagealarm.mp3", "damagealarm2.mp3"],
	borgWeapon: ["borg_cut_clean.mp3", "borg_cut_2.mp3", "borg_cut_3.mp3"],
	borgAdapt: ["borg_adapt.mp3", "borg_adapt2.mp3"],
	phaser: ["tng_phaser_clean.mp3", "tng_phaser2_clean.mp3", "tng_phaser3_clean.mp3"],
	torpedo: ["tng_torpedo_clean.mp3", "tng_torpedo2_clean.mp3"],
	warp: ["tng_warp_out1.mp3", "tng_warp_out2.mp3"],
	warpExit: ["tng_warp_flash.mp3"],
	wormhole: ["bajoran_wormhole.mp3"],
	beacon: ["probe_launch_1.mp3"]
};

export type Sound = keyof typeof files;

// whether a name from the computer core is one of the sounds, as scenarios name them
export function isSound(name: string): name is Sound {
	return Object.hasOwn(files, name);
}

const buffers = new Map<string, Promise<AudioBuffer>>();

function buffer(file: string): Promise<AudioBuffer> {
	if (!buffers.has(file)) {
		buffers.set(file, load(folder + file));
	}
	return buffers.get(file)!;
}

// one of a sound's files, chosen at random
function pick(name: Sound): Promise<AudioBuffer> {
	const choices = files[name];
	return buffer(choices[Math.floor(Math.random() * choices.length)]);
}

export function preload(): void {
	Object.values(files).flat().forEach(buffer);
}

export async function chirp(name: Sound): Promise<void> {
	await play(await pick(name));
}

// play one of a sound's files a number of times in a row, resolving when the last ends
export async function repeat(name: Sound, times: number): Promise<void> {
	const loaded = await pick(name);
	for (let i = 0; i < times; i++) {
		await play(loaded);
	}
}

// loop a sound until the returned function is called, or for a number of repeats when given
export function loop(name: Sound, repeats: number = Infinity): () => void {
	let source: AudioBufferSourceNode | null = null;
	let stopped = false;
	pick(name).then(loaded => {
		if (!stopped) {
			source = context.createBufferSource();
			source.buffer = loaded;
			source.loop = true;
			source.connect(master);
			source.start();
			if (Number.isFinite(repeats)) {
				source.stop(context.currentTime + loaded.duration * repeats);
			}
		}
	});
	return () => {
		stopped = true;
		source?.stop();
	};
}

// sound effects the computer core plays, such as warp or a mission's weapons fire
on("effect", event => {
	if (isSound(event.sound)) {
		chirp(event.sound);
	}
});

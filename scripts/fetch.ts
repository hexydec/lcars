// download the files kept out of git: the TrekCore sounds named in src/sounds.ts, and the Piper voice models
// usage: node scripts/fetch.ts   (files already downloaded are skipped)
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import config from "../server/config.ts";

const project = path.resolve(import.meta.dirname, "..");
const headers = { "User-Agent": config.userAgent };

const trekcore = "https://www.trekcore.com/audio/";
const soundFolder = path.join(project, "public/sounds/trekcore");

// the voice: a 7-Zip archive holding the model and its settings, of which only the model is taken, as the settings are kept in git
const voiceUrl = "https://www.dropbox.com/scl/fi/41pvyoo9lvpie2kabky4x/fedcomp.7z?rlkey=85twwxj7rrq34c1u5x5ew585r&dl=1";
const voiceModel = path.join(project, config.piper.model);

// the other voices, by their name in piper.voices: each model and its settings are downloaded from this folder
const voiceFolders: Record<string, string> = {
	admiral: "https://raw.githubusercontent.com/dividebysandwich/piper-voice-models/main/Picard/"
};

// save a download to a file, streamed so large files are not held in memory
async function download(url: string, file: string): Promise<void> {
	const response = await fetch(url, { headers });
	if (response.ok && response.body) {
		await pipeline(response.body, createWriteStream(file));
	} else {
		throw new Error(`${url} returned ${response.status}`);
	}
}

// every sound file named in src/sounds.ts
async function soundFiles(): Promise<string[]> {
	const source = await readFile(path.join(project, "src/sounds.ts"), "utf8");
	return [...new Set(source.match(/[\w-]+\.mp3/g) ?? [])];
}

// download the sounds not already present, finding each one's folder from TrekCore's audio page
async function fetchSounds(): Promise<void> {
	const missing = (await soundFiles()).filter(file => !existsSync(path.join(soundFolder, file)));
	if (missing.length) {
		const page = await (await fetch(trekcore, { headers })).text();
		const links = [...page.matchAll(/href="([^"]+\.mp3)"/g)].map(match => match[1]);
		await mkdir(soundFolder, { recursive: true });
		for (const file of missing) {
			const link = links.find(href => href.split("/").at(-1) === file);
			if (link) {
				await download(new URL(link, trekcore).href, path.join(soundFolder, file));
				console.log(`Sound: ${file}`);
			} else {
				console.log(`Sound: ${file} is not on ${trekcore}`);
			}
		}
	} else {
		console.log("Sounds: all present");
	}
}

// download the voice archive and extract the model with tar, which reads 7-Zip archives in its Windows and macOS (bsdtar) versions
async function fetchVoice(): Promise<void> {
	if (existsSync(voiceModel)) {
		console.log("Voice: present");
	} else {
		const archive = path.join(tmpdir(), "fedcomp.7z");
		console.log("Voice: downloading (110 MB)");
		await download(voiceUrl, archive);
		const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
		await mkdir(path.dirname(voiceModel), { recursive: true });
		const result = spawnSync(tar, ["-xf", archive, "-C", path.dirname(voiceModel), path.basename(voiceModel)], { stdio: "inherit" });
		await rm(archive);
		if (result.status === 0) {
			console.log(`Voice: ${path.relative(project, voiceModel)}`);
		} else {
			throw new Error("Unable to extract the voice. Install bsdtar or 7-Zip, and extract the .onnx file from the archive into models/.");
		}
	}
}

// download the other voices not already present, the model and its settings from the same folder
async function fetchVoices(): Promise<void> {
	for (const [name, folder] of Object.entries(voiceFolders)) {
		const model = path.join(project, config.piper.voices[name]);
		if (existsSync(model)) {
			console.log(`Voice ${name}: present`);
		} else {
			console.log(`Voice ${name}: downloading`);
			await mkdir(path.dirname(model), { recursive: true });
			await download(folder + path.basename(model), model);
			await download(`${folder}${path.basename(model)}.json`, `${model}.json`);
			console.log(`Voice ${name}: ${path.relative(project, model)}`);
		}
	}
}

await fetchSounds();
await fetchVoice();
await fetchVoices();

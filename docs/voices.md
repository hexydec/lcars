# Voices and sounds

## Voice

The computer's voice is `piper.model`, fedcomp, from a collection of Piper voices on Hugging Face. To change it, point `piper.model` at another Piper `.onnx` voice whose `.onnx.json` settings are beside it at the same address, with `.json` added. The other voices are in `piper.voices`.

To change how fast a voice speaks, set `length_scale` for it by name in `piper.inference`: higher is slower. The computer's is 1.1. Its other settings, `noise_scale` and `noise_w`, can be set the same way, over those downloaded with the voice. The filter and echo added in the browser are set in `src/voice.ts`.

If the voice says a name wrongly, add a respelling to `piper.pronounce`, such as `"Worf": "Wharf"`. Each entry is matched whole and with the same capitals, and is replaced just before the text is spoken. A word joined to another by a hyphen or apostrophe is not matched, so `"X": "10"` changes "Rigel X" but not "X-ray".

The list includes Roman numerals from II to XX, so "Rigel IV" is said "Rigel four" rather than "Rigel Roman four", and "Rigel V" rather than "Rigel vee". I isn't listed, as it would also catch the I in "Can I", so places numbered one are named with a 1 on the star chart, such as Talos 1.

Sentences the computer says often are voiced on the startup screen, and what it will say on arriving at the end of a journey is voiced ahead of time, all kept in the browser's cache, so they play without waiting for Piper. Arrival lines are voiced as the ship sets off, once any reply under way has been voiced, so they never hold one up.

## Other voices

Characters in a mission can have their own Piper voice. `piper.voices` in `config.json` names each one with the address it is downloaded from, with its `.onnx.json` beside it: the admiral is Picard and the Thorlian commander is Jarvis. Each is downloaded at startup. Transmissions are played through a comms channel filter rather than the computer's. A voice that isn't set up falls back to the computer's.

## Sounds

Files in `public/sounds`, mapped in `src/sounds.ts`. Where a sound has several files, one is picked at random each time.

| Sound | Files | When |
| --- | --- | --- |
| received | `computerbeep_20`, `computerbeep_75` | the wake word is heard alone |
| processing | `computerbeep_29`, `34`, `35`, `39`, `50`, `51`, `66`, `67`, `processing`, `processing2`, `processing3` | a command is sent |
| executed | `input_ok_3_clean` | a command has changed something: alerts, timers, the personal log or memory |
| answer | `input_ok_2_clean` | the model's answer is ready, before it is spoken |
| denied | `alert14`, `denybeep1` | an entry is refused: a rejected code, "Unable to comply", nothing found |
| warning | `alarm03` | a request fails, followed by "Warning: the request could not be completed." |
| timer | `alert09` | a timer goes off |
| incoming | `computerbeep_42` | a reminder goes off |
| transmissionEnd | `computerbeep_16` | a listening window closes with nothing said |
| screen | `scrshow` | a sidebar button or control is pressed |
| yellowAlert | `voy_redalert_2` | yellow alert |
| blueAlert | `voybluealert` | blue alert |
| redAlert | `tng_red_alert3` | red alert, played four times |

The files come from [TrekCore](https://www.trekcore.com/audio/), where you'll find more, and are served with the site. The **Credits** button, beside Help and Setup, credits them, with the voices, models and sources of information. To change a sound, add its file to `public/sounds` and edit the paths in `src/sounds.ts`.

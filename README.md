# Computer

An LCARS ship's computer that runs entirely on your machine. It listens for the wake word "computer", answers with a local LLM, speaks with a local voice, and keeps long-term memory as Markdown files.

- **Listening:** Firefox 160+ on-device speech recognition.
- **Thinking:** any OpenAI-compatible LLM server (openset-llm or Ollama), with tools to list, read, create, append to, edit and search memory.
- **Speaking:** Piper, shaped in the browser with a filter and short echo.

Replies are streamed. Each sentence is voiced as soon as the model finishes writing it, and plays while the next is still being generated.

## Requirements

1. **Node 22.18+**. The server runs its TypeScript directly with Node.
2. **An LLM server** with an OpenAI-compatible API and tool calling. Set `llm.url` and `llm.model` in `config.json`. Anything in `llm.options` is added to every request.
   - **openset-llm** in WSL2: fast CPU inference for the Bonsai models. Install it with the 4b model, then start it:
     ```
     curl -fsSL https://raw.githubusercontent.com/opensetlabs/openset-llm/main/get.sh | OPENSET_LLM_MODEL=4b bash
     openset-llm serve
     ```
     Set `llm.url` to `http://127.0.0.1:8080/v1`.
   - **Ollama**: set `llm.url` to `http://127.0.0.1:11434/v1` and `llm.model` to a tool-calling model such as `granite4:micro`. `"keep_alive": "30m"` in `llm.options` keeps the model loaded, with its cache, for 30 idle minutes instead of Ollama's default 5. Use `-1` to keep it loaded indefinitely.

   When it starts, and whenever the system prompt changes, the server sends the system prompt to the LLM so the first question doesn't have to wait for it to be read.
3. **Ollama** for memory search, whichever LLM server you use: `ollama pull granite-embedding:30m`.
4. **Piper**: unzip `piper_windows_amd64.zip` from <https://github.com/rhasspy/piper/releases> into the project, so the program is at `piper/piper.exe`. `npm run fetch` downloads the voice model into `models/`, next to its `.onnx.json` settings, which are in git. Paths in the `piper` section of `config.json` are relative to the project folder.
5. **Firefox 160 or later.** The first time you click Start, Firefox downloads its English speech model.

### Private settings

Settings you don't want in git go in `config.local.json`, which is gitignored. Copy `config.local.sample.json` to start it: your home location for the weather, your calendar link, your authorisation code and your music folder. Its values are merged over `config.json` when the server starts, so it only needs the keys you're changing.

### Memory banks

Your memory lives in `memory/`, which is gitignored, as it holds your ship, crew and everything the computer records. Copy `memory-sample/` to `memory/` to start, then edit the ship and crew files in `memory/core/` to make it yours.

## Running

```
npm install
cp config.local.sample.json config.local.json
cp -r memory-sample memory
npm run fetch
npm run dev
```

Open the Vite URL in Firefox. Click **Start** to switch on the microphone, then:

- Say "Computer, what is the length of the ship?" as a single phrase, or
- Say "Computer", wait for the chirp, then give the command within 8 seconds.

You can also type commands into the box at the bottom. They work without the microphone.

To cancel, press **Cancel** or Escape. This stops the command being carried out and anything being said. It also drops a request waiting for the authorisation code. While the computer is listening, you can say "cancel", "never mind", "belay that", "disregard" or "forget it" instead. The microphone is off while the computer works and speaks, so use the button or Escape then. Anything the command already did, such as writing to memory, stays done.

For production, run `npm run build` then `npm start`. The server then serves `dist/` on the port set in `config.json`.

## Memory

```
memory/
  core/   protected: you write these, the computer can only read them
  data/   maintained by the computer
```

- `core/index.md` and `data/index.md` are included in the system prompt. Keep them short: they are re-read whenever they change.
- Every exchange is recorded in `data/logs/YYYY-MM-DD.md` by the server, without involving the model.
- Put the computer's directives and the most important facts in `core/index.md`. List your other reference files there too, so the computer knows to look them up.
- The protected folders are set by `memory.protected` in `config.json`. The memory tools refuse any write inside them, and any path outside `memory/`.
- The Memory panel shows everything stored. Protected folders are marked Locked.
- `data/logs/personal/YYYY-MM-DD.md` holds personal log entries (see below).
- `data/classified/` needs your authorisation code (see below).
- The computer can't replace a whole file. `write_memory` only creates new files, `append_memory` adds facts, and `edit_memory` replaces one exact passage. This stops small models from wiping a file by rewriting it.

### Search

Memory is searched by meaning, so "favourite drink" finds "Favorite drink: Earl Grey" and "scared of beaming" finds "Afraid of transporters".

- Each line of every memory file is embedded with an Ollama embedding model. Pull it once:
  ```
  ollama pull granite-embedding:30m
  ```
- The vectors are kept in `cache/memory-index.json`. A file is re-embedded when its contents change, including when you edit it by hand. Delete the file to rebuild the index from scratch. It also rebuilds when you change `search.model`.
- Every question is searched automatically, and up to `search.recall` lines scoring at least `search.recallScore` are added to it. Lines from the two index files are left out, as they are already in the system prompt.
- The model can also call `search_memory` itself. `search.results` and `search.minScore` control how many lines that returns and the lowest relevance kept.

## Weather and news

- **`get_weather`** reads current conditions and the forecast for today and tomorrow from [Open-Meteo](https://open-meteo.com/), which is free and needs no key. Set `weather.place`, `weather.latitude` and `weather.longitude` for your home in `config.local.json`. Only the coordinates are sent.
- **`get_headlines`** reads the latest `news.count` headlines from one of the RSS feeds in `news.feeds`. The model picks a feed by name; the first is the default. Add any RSS feed under a short name, such as `"sport": "https://feeds.bbci.co.uk/sport/rss.xml"`.

## Other tools

All of these run on the server; the model only decides when to call them.

| Ask about | Tool | Source |
| --- | --- | --- |
| Sunrise, sunset, daylight, UV, the moon | `get_daylight` | Open-Meteo forecast; moon phase is calculated |
| Sea temperature, waves, tides | `get_sea` | Open-Meteo marine. Tide times are estimated from hourly sea level, so treat them as approximate |
| Your appointments | `get_calendar` | Your published Outlook calendar (below) |
| Sums and unit conversions | `calculate` | Built-in parser, no `eval`. Converts with `<value> <unit> to <unit>` |
| People, places, things | `wikipedia` | Wikipedia search, then the opening sentences of the article (`wikipedia.sentences`) |
| Timers and reminders | `set_timer`, `list_timers`, `cancel_timer` | Kept in `cache/timers.json` |
| The computer itself | `status_report` | Processor, memory, storage, uptime, loaded models, voice, timers. Needs authorisation |
| Music | `search_music`, `play_music`, `music_control` | Your music folder (below) |
| Red or yellow alert | `set_alert` | |
| A personal log | `start_personal_log` | |

The date, time and stardate are sent with every request, so no tool is needed for them. Stardates use the Kelvin timeline format: the year, then the day of the year, such as 2026.356.

Requests to outside services send the `userAgent` from `config.json`. Wikipedia asks for a descriptive one with a contact URL.

### Calendar

In Outlook on the web, go to **Settings → Calendar → Shared calendars → Publish a calendar**. Choose the calendar and **Can view all details**, then copy the **ICS** link into `calendar.url` in `config.local.json`. Anyone with the link can read the calendar, so keep it out of git. Recurring meetings and Outlook's Windows time zone names are handled. `calendar.days` sets how far ahead the computer looks by default.

### Timers, reminders and alerts

The browser keeps a connection open to `/api/events`, and the server pushes timers, reminders, alert conditions and the personal log state through it. When a timer or reminder goes off, every open browser plays an alert tone and speaks it. If no browser is open, it is held and announced when one connects.

Red alert turns the interface red, flashes it and sounds the klaxon four times. Yellow alert turns it amber with a single tone. Say "stand down" or "cancel red alert" to return to normal.

### Personal log

Say "Computer, begin personal log". After "Recording", everything you say is written word for word to `data/logs/personal/YYYY-MM-DD.md`, with the stardate and time. No wake word is needed and the model isn't involved. Say "Computer, end log" to finish.

### Music

Set `music.root` in `config.local.json` to your music folder. The server lists every `.mp3`, `.ogg`, `.opus`, `.flac`, `.m4a` and `.wav` file below it in the background when it starts, and again after 10 minutes. Titles, albums and artists are taken from the folder layout, `artist/album/01 - title.mp3`, not from tags.

- **"Play The Prodigy"** or **"play The Day Is My Enemy"**: words that name a folder queue every track in it, in order. Ask for it shuffled to shuffle.
- **"Play Destination Unknown"**: words that only match song titles queue just those songs.
- **"Pause the music"**, **"resume"**, **"next track"**, **"previous"**, **"stop"**, **"what's playing?"**: these go to `music_control`.

The **Audio** panel shows what's playing. It has a position bar, transport buttons, volume, a search box (**Play** or **Shuffle**) and the queue. Click a track to jump to it. Music plays in the browser, streamed from `/api/music/file`. It is turned down while the computer waits for a command or speaks. Every open browser follows the same player.

### Crew locations

"Where is Nova?", "Where's the captain?", "Who is on the bridge?" and "Where is everyone?" are answered from `memory/core/crew/schedule.json`, without the model. Each crew member has a name, other names they go by (such as a first name or rank), their quarters, and rules. A rule puts them in a place from one time to another, on the days given or every day. A rule that passes midnight belongs to the day it starts on.

Each person's own rules are checked first, in order, then the `common` rules everyone shares, such as sleep and meals. Set `"shared": false` on anyone who keeps to their own rules, such as the ship's cat. A name said in a question picks the person who goes by it; when several do, as "cats" might, they are all given, and the longest name said wins. Outside every rule, a place is picked from the person's `free` list, or the shared one. The pick is random but held for the hour, so asking twice gives the same answer. List a place more than once to make it likelier. `quarters` means the person's own quarters. The file is read on every request, so edits apply at once. See `memory-sample/core/crew/schedule.json` for an example.

### Self-destruct

"Computer, initiate self-destruct sequence, command authorisation <code>" starts it. It always needs the authorisation code. Give the code in the same command ("..., command authorisation Picard four seven alpha"), or wait for "Authorisation required." and give it then. The music stops, the red alert klaxon sounds, and the computer warns once that the sequence has begun. The interface then locks to a countdown of `selfDestruct.minutes` (5 by default). Every other command is refused until "Computer, cancel self-destruct", which needs the code again. If the countdown runs out, the screen goes dead for 15 seconds and the computer returns to normal.

### Shields

"Raise shields", "shields up", "lower shields" and "shields down" work at any time, without the model. The top bar shows "Shields up" while they are raised.

### Authorisation

Anything under `data/classified/` (`memory.classified`), and the tools listed in `auth.tools` (`status_report` by default), need your authorisation code. When the model tries to use a classified file or one of those tools, the server holds the request and the computer says "Authorisation required." Say or type the code within 20 seconds. The input box masks it, and it isn't shown in the log, saved in the history, logged or sent to the model. Then:

- **Correct code:** the held request carries on. The code authorises that one request only, so every protected command asks for it again.
- **Wrong code:** "Authorisation code rejected." You can try again.
- **`auth.attempts` wrong codes:** access is locked for `auth.lockoutMinutes`.
- **"Cancel":** drops the request.

Classified files are left out of automatic recall, `search_memory`, listings of the wider memory and the Memory panel.

The code is checked against `auth.codeHashes` in `config.local.json`, a list of accepted codes. Each is the SHA-256 of the code in lower case, with spaces and punctuation removed and spoken numbers turned into digits. So "Picard Alpha 1" and "picard alpha one" both become `picardalpha1`. To set a new code:

```
node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" picardalpha1
```

Numbers can be said or recognised in any mix of words and digits, such as "2 hundred and 47". Speech recognition may drop or mishear words it doesn't know, such as surnames, so the code is also tried without its first word. Add that shorter form as a second entry in the list to accept it.

This is for fun, not security. Anyone with access to the machine can read the files.

## Simulations

"What simulations are there?" lists the scenarios in `scenarios/`. "Begin simulation Ion Storm" starts one (the name can be run together, as speech recognition sometimes does), and "end simulation" stops it. While one runs, the top bar shows its title and hull integrity. The scenario's own commands are answered first, and anything it doesn't know goes on as normal. "Options" or "what should we do?" gives a hint for the current stage. Events in the scenario, such as arriving somewhere or taking damage, are spoken when the computer is free, and you can answer without the wake word.

A scenario is a JSON file of stages. Each stage can have:

- `enter`: actions run when the stage begins.
- `commands`: what it understands. Each has `heard`, a list of patterns over the words said, and `do`, its actions. The words are lower case, with the wake word, punctuation, "the", "a" and "please" taken out. Commands are tried in order, the stage's then the scenario's own, and the first whose pattern matches and whose `when` test passes is used. What a pattern captures can be used as `{1}`, `{2}` and so on.
- `every`: actions repeated every so many seconds, while a test passes.
- `watch`: actions run once when a test starts to pass, such as the hull failing.
- `hints`: what "options" says.

Speech recognition often misspells made-up names, such as "kalon" or "klon" for Kaelon. A scenario's `aliases` give the other spellings of each name as patterns over whole words. These are put right before commands are matched, so the patterns only need the real name.

A scenario's fixed lines are voiced when the server starts and kept in `cache/voice`, so they play without waiting for Piper. Lines that include values are kept the first time they are said.

The scenario's `values` hold its state, such as `hull` and `shields`, and text can include them in braces: "Hull integrity at {hull} percent." Tests compare values with `is`, `below` and `above`.

The actions are:

- **`say`:** speak.
- **`message`:** an incoming transmission, `from` someone, in a `voice` set up in `piper.voices`.
- **`sound`:** play one of the sounds in `src/sounds.ts`.
- **`play`:** play an audio clip by its file name, from `scenarios/`. Clips are kept out of git, as they're usually the show's own audio, so anyone running the scenario needs to add them.
- **`set` and `add`:** change values.
- **`stage`:** move to another stage. Anything still due from the stage before is dropped.
- **`after`:** do something in so many seconds.
- **`if`:** do `then` or `else` depending on a test.
- **`alert`:** set the alert condition.
- **`screen`:** change what is ahead of the ship, as the main viewer shows it. It also resets the magnification.
- **`viewer`:** `true` or `false`, to turn the main viewer on or off for the crew.
- **`travel`:** set off at warp, `to` a place so many `lightYears` away, at the `warp` asked for. It refuses more than `simulation.maxWarp`, runs `depart` once under way, and `arrive` on arrival. Journeys are spoken in ship time and take `simulation.secondsPerDay` seconds for each day. The viewer shows warp on departure, and stars on arrival, before `arrive` runs.
- **`end`:** `won` or `lost`. Losing destroys the ship.

`scenarios/ion-storm.json` is a short example.

### Main viewer

Every simulation has a main viewer above the log. "On screen" turns it on and "off screen" turns it off. "Magnify" doubles the magnification, "magnify factor four" sets it, "zoom out" halves it and "normal view" resets it, up to `simulation.maxMagnify`. Magnifying brings the subject to the middle of the view. A scenario can have its own commands for these, and those come first.

The view is drawn in code from layers, named in the scene with `+` between them and drawn in that order. The scenario sets the starting scene with `screen` at the top level, `stars` if it does not, and changes it with the `screen` action:

| Layer | Shows |
| --- | --- |
| `stars` | Stars drifting past |
| `warp` | Stars streaking past at warp |
| `starbase` | A space station |
| `planet`, `borg-planet` | A distant planet, or one the Borg have assimilated |
| `orbit`, `borg-orbit` | The same seen from orbit |
| `anomaly` | An energy distortion |
| `wormhole` | An open wormhole |
| `conduit` | Inside a wormhole or conduit |
| `storm` | An ion storm |
| `borg-ship` | A Borg ship, closing in over twenty seconds |
| `beacon` | A flashing warning beacon |

For example, `"stars+borg-orbit+borg-ship"`. When hull integrity falls, the viewer shakes, with a blue shimmer if the shields took the hit or a burst of fire if they didn't.

### Other voices

Characters in a simulation can have their own Piper voice. Add each to `piper.voices` in `config.local.json` by name, such as `"voices": { "admiral": "models/my-voice.onnx" }`, with its `.onnx.json` file next to it. Transmissions are played through a comms channel filter rather than the computer's. Extra voices in `models/` are kept out of git. A voice that isn't set up falls back to the computer's.

## Sounds

Files in `public/sounds/trekcore`, mapped in `src/sounds.ts`. Where a sound has several files, one is picked at random each time.

| Sound | Files | When |
| --- | --- | --- |
| received | `computerbeep_20`, `computerbeep_75` | the wake word is heard alone |
| processing | `computerbeep_29`, `34`, `35`, `39`, `50`, `51`, `66`, `67`, `processing`, `processing2`, `processing3` | a command is sent |
| executed | `input_ok_3_clean` | a command has changed something: music, alerts, timers, the personal log or memory |
| answer | `input_ok_2_clean` | the model's answer is ready, before it is spoken |
| denied | `alert14`, `denybeep1` | an entry is refused: a rejected code, "Unable to comply", nothing found |
| warning | `alarm03` | a request fails, followed by "Warning: the request could not be completed." |
| timer | `alert09` | a timer goes off |
| incoming | `computerbeep_42` | a reminder goes off |
| transmissionEnd | `computerbeep_16` | a listening window closes with nothing said |
| screen | `scrshow` | a sidebar button is pressed |
| yellowAlert | `voy_redalert_2` | yellow alert |
| blueAlert | `voybluealert` | blue alert |
| redAlert | `tng_red_alert3` | red alert, played four times |

The `trekcore/` files come from [TrekCore](https://www.trekcore.com/audio/), where you'll find more. They're kept out of git, as they're the show's own audio. `npm run fetch` downloads every file named in `src/sounds.ts`, finding each one on TrekCore's audio page, and skips any already there; run it again after adding a sound. `npm run sounds` generates two placeholder WAVs, `acknowledge.wav` and `processing.wav`, if you'd rather not use them. To change a sound, edit the paths in `src/sounds.ts`.

## Testing

- `node scripts/eval-loop.ts <model>` runs whole conversations against a scratch copy of memory and checks what was saved and said, and how long it took. Add `+<answer model>` to test split mode, where a second model writes the replies.
- `node scripts/eval-tools.ts <model>` checks a model's first move (which tool, if any) for 20 requests.
- `node scripts/bench-models.ts [model ...]` measures how fast each tool-capable Ollama model reads our prompt and writes an answer.

## Voice

The voice is `models/en_US-fedcomp-medium.onnx`. To change it, point `piper.model` at a different Piper `.onnx` voice, with its `.onnx.json` file next to it.

If the voice says a name wrongly, add a respelling to `piper.pronounce` in `config.local.json`, such as `"pronounce": { "Worf": "Wharf" }`. Each word is matched whole, in any case, and replaced just before it is spoken. Try spellings by piping a sentence to `piper/piper.exe --model models/en_US-fedcomp-medium.onnx --output_file test.wav`.

To change how fast it speaks, set `length_scale` under `inference` in the voice's `.onnx.json`: higher is slower. It is currently 1.2; above 1.3 the voice starts to sound bad. The filter and echo added in the browser are set in `src/voice.ts`.

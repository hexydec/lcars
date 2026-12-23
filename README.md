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
4. **Piper**: unzip `piper_windows_amd64.zip` from <https://github.com/rhasspy/piper/releases> into the project, so the program is at `piper/piper.exe`. `npm run fetch` downloads the voice model into `models/`, next to its `.onnx.json` settings, which are in git, and the admiral's voice for missions, from [piper-voice-models](https://github.com/dividebysandwich/piper-voice-models/tree/main/Picard). Paths in the `piper` section of `config.json` are relative to the project folder.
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

The box at the bottom shows the command as it is heard, without the wake word. You can also type commands into it, without the wake word, and they work without the microphone.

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

### The ship

The ship has a position on the star chart, a course, shields, a hull, and a main viewer. All of it is handled without the model, and saved in `cache/ship.json`, so it is where you left it when the computer restarts. A new ship starts docked at `ship.start` (Earth Spacedock). Delete the file to start again.

**Navigation.** The helm needs a destination, a speed, and "engage". Give them together, "set a course for Vulcan, warp 8, engage", or one at a time: "set a course for Vulcan", then "warp 8", then "engage" (or "make it so"). The helm keeps what it has been given, so "engage" alone asks "Please specify a destination" or "Please specify a warp speed" for whatever is missing. A course can name a system, a planet or a station, and "take us home" heads for Earth Spacedock. Other names a place goes by, and the ways it is misheard or mistyped, such as "vlucan", are its `aliases` in the star map. "Engage" with no speed given goes at `ship.cruisingWarp` (6) between systems, and on a hop at `ship.systemWarp` (1) within a system, or at full impulse to somewhere within half a unit, such as a station in orbit of the planet the ship is at. Orbiting, docking and choosing a planet at the edge of a system go the same way.

If the course named a planet or station, the ship drops out of warp a little short of it, carries straight on at full impulse, and goes into orbit or docks when it gets there. If it named only the system, it drops out at the edge of the system, and the computer lists its planets and stations and asks "Which planet?" (or "Which destination?" where there are stations). Answer with a name, "the second one" or "planet 3", and the ship goes there at full impulse. The question stays open for two minutes while you give other orders, until you answer it, leave the system or say "cancel". "All stop" drops out of warp into deep space.

Every journey runs to the same timeline on the computer core and the main viewer. The ship turns to its new heading first, taking longer the further it turns. At warp it then gathers speed for 1.4 seconds and jumps, and only then leaves the system, with the warp sound. "All stop" before the jump leaves the ship where it was. The engines hum from the moment the ship engages until it arrives, quietly, and quieter still while the computer is busy with a command. The hum rises as the ship gathers speed and goes to warp, and falls as it drops out, in step with the stars on the viewscreen. It is generated in the browser, `src/hum.ts`, as noise shaped to the spectrum of TNG's engine sound.

Between systems the speed is a warp factor, "warp 6", "warp nine point two" or "maximum warp", up to `ship.maxWarp`. It can be put many ways, such as "set speed to maximum warp", "go to warp 8" or "increase to warp 9". Under way, a new speed alone, such as "warp 9" or "half impulse", changes speed at once on the course, from where the ship is, with no need to engage again. Within a system it is "full impulse", "half impulse" or "one quarter impulse", for getting close to planets. A warp factor within a system makes a short hop: the ship jumps to warp, drops out a little short of the planet or station, and goes on at full impulse. Full impulse is `ship.impulseSpeed` (0.3) units of the system each second, half impulse half that, and one quarter impulse a quarter, so the further the planet, the longer it takes. Planets lie one unit apart, the first one unit from the star.

Travel takes `ship.secondsPerDay` (30) real seconds for each day of ship time, so 16 light years to Vulcan at warp 8 takes about 6 days, or three minutes. Speed rises with the warp factor to the power of ten thirds, so warp 9.2 is about 1,630 times the speed of light. Warp 1, the speed of light, is four times full impulse, and the same warp factor covers ground as fast within a system as between systems, so a hop at maximum warp is over in an instant. The computer speaks journeys in ship time.

**Orbit and docking.** "Standard orbit" orbits the system's main planet, and "orbit Mars" a named one, at once, at full impulse. "Break orbit", "dock", "dock at Spacedock" and "undock". Orbiting or docking somewhere in another system lays in a course there, to give a warp speed and engage.

**Where things are.** "Where are we", "ETA", "how far is Romulus", "how long to Qo'noS at warp 9", "nearest starbase", "what systems are nearby", "scan" or "list planets" for the system the ship is in, "what planets are in the Bajor system", and "tell me about Andoria".

**Ship's systems.** "Raise shields", "shields up", "lower shields" and "shields down". "Weapons status", and "fire", which needs a target. "Damage report".

**Damage and repairs.** Missions damage the real ship, and the damage stays until it is repaired. Each open hull breach vents `ship.ventDamage` percent of the hull every `ship.ventSeconds` seconds. "Seal deck 3" and "seal all breaches" put force fields over them. "Send repair crews" restores `ship.repairRate` percent of the hull each second, once every breach is sealed. Docking at a starbase seals every breach and repairs the ship at `ship.dockRepairRate` percent a second. Either way, the computer says when repairs are complete. Below `ship.weaponsMinimum` percent the weapons go offline, and a mission can knock them out too. Repairs bring them back.

If the hull fails, or the self-destruct countdown runs out, the ship is lost: the screen goes dead, and Starfleet Command sends word that a replacement is waiting at `ship.start`.

**The journey.** Once a course is laid in, the top row shows where the journey begins, the way to where it is bound, the speed, and how long it will take in ship time, with an Engage button that engages it as the order would. Under way, the ship moves along the way and the time to arrival counts down. The ship moves along as the main viewer does, through every leg, such as a warp hop and the approach at impulse after it, and a change of speed on the way carries on from where it is.

**The top bar** always shows the ship's speed, the shields, the weapons, and how operational the ship is, which is its hull integrity from 0 to 100 percent. Hover over it for any breached decks and repairs under way. The mission under way, if any, is shown there too.

**Displays.** The main viewer fills the main panel when the computer starts, and the Log button shows the conversation instead. The Viewscreen button brings the viewer back, and the Star Chart button shows the chart. "Show star chart", "close star chart" and "viewscreen full screen" do the same by voice. "On screen", "off screen", "magnify", "magnify factor four", "zoom out" and "normal view" are described under [Main viewer](#main-viewer). The viewer is a camera on the front of the ship, moving through space as the ship does, at its real speed, over one field of stars that streak past at the ship's speed and sweep across as it turns. The streaks are longer the higher the warp factor. Every star, planet and station of the system the ship is in, has left or is bound for is where it really lies, at the size it really appears. So whatever you can see grows as the ship nears it and shrinks as it leaves, however fast it goes, and anything too far off to see comes into view once the ship is near enough. In orbit the planet is below, facing the way the ship came in, and when docked the station is alongside. A journey plays as one movement:
- **Turning:** the ship swings round to its new heading first, with the stars sweeping across and whatever was ahead moving off to the side.
- **Moving off:** anything near grows and passes under the camera as the ship leaves it behind.
- **Going to warp:** the ship gathers speed and jumps to warp with a flash, then builds up from impulse to warp speed over a second or so. Anything near rushes away, and the stars stretch into streaks as it speeds up. At warp 1 the system slips away behind; at maximum warp it is gone in a moment.
- **Dropping out:** the ship sheds speed at a steady rate down to impulse, which takes about a second from warp 1 and about seven from maximum warp, and the streaks shorten with it. Planets come into view over its last few seconds, and the one it is bound for grows steadily as it slows, and on into orbit at impulse.
- **Arriving:** the planet or station grows as the ship comes in at impulse, and settles into orbit below, or alongside to dock.

Each planet and station has its own place in its system, so a course within a system has a direction too.

The star chart shows each power's territory, every system, with starbases boxed, the ship, and its course. Drag to move around, scroll to zoom, and click a system for its planets, stations and description. "Set course for the system" lays in a course to its edge, and the "Set course" button by each planet or station lays in a course straight there, as the order would. The course then waits in the top row for a speed, or the Engage button. "Centre on ship" brings the ship back into view.

### The star chart

`starmap/systems.json` holds the chart: about 60 systems placed by hand, in light years from Sol, with east to the right and north up. The Klingon Empire is to the north-east, about 112 light years to Qo'noS. The Romulans are north, beyond the Neutral Zone. Bajor and the Cardassians are to the south-west. Systems named after real stars, such as 40 Eridani for Vulcan, are about their real distance from Earth. The rest are placed where the shows suggest.

Each system has a `name`, `aliases` (other names, and how speech recognition might hear them, such as "kronos"), `x` and `y`, the `power` it belongs to, its `star` colour, a `description`, its `planets` with their class, and any `stations`. Planets and stations can have `aliases` too, such as "marse" for Mars. A planet can be a `moon` of another. `main` names the planet ships orbit when none is named, which is otherwise the first class M planet. Station `kind` is `starbase`, `station` or `shipyard`, and `orbit` names the planet a station is in orbit of. `powers` gives each power's colour on the chart.

The planet classes used are B (geothermal), D (planetoid or moon), H (desert), J (gas giant), K (adaptable), L (marginal), M (Earth-like), N (reducing), O (ocean), P (ice) and Y (demon). The viewer draws each one differently. The names and classes come from the shows and from [STAPI](https://stapi.co/), the Star Trek API built from Memory Alpha. Where those don't give a class, it is a best guess.

Names such as Qo'noS can be given a pronunciation in `piper.pronounce`, as `config.json` does for Qo'noS, Ty'Gokor, T'Khut and H'atoria.

### Authorisation

Anything under `data/classified/` (`memory.classified`), and the tools listed in `auth.tools` (`status_report` by default), need your authorisation code. When the model tries to use a classified file or one of those tools, the server holds the request and the computer says "Authorisation required." Say or type the code within 20 seconds. The input box masks it, and it isn't shown in the log, saved in the history, logged or sent to the model. Then:

- **Correct code:** the held request carries on. The code authorises that one request only, so every protected command asks for it again.
- **Wrong code:** "Authorisation code rejected." You can try again.
- **`auth.attempts` wrong codes:** access is locked for `auth.lockoutMinutes`.
- **"Cancel":** drops the request.

Classified files are left out of automatic recall, `search_memory`, and listings of the wider memory.

The code is checked against `auth.codeHashes` in `config.local.json`, a list of accepted codes. Each is the SHA-256 of the code in lower case, with spaces and punctuation removed and spoken numbers turned into digits. So "Picard Alpha 1" and "picard alpha one" both become `picardalpha1`. To set a new code:

```
node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" picardalpha1
```

Numbers can be said or recognised in any mix of words and digits, such as "2 hundred and 47". Speech recognition may drop or mishear words it doesn't know, such as surnames, so the code is also tried without its first word. Add that shorter form as a second entry in the list to accept it.

This is for fun, not security. Anyone with access to the machine can read the files.

## Comms

Messages arrive over comms, from Starfleet Command and the characters in a mission. When one arrives, the incoming message sound plays and the Comms button in the sidebar lights up with the number waiting. Nothing is said until you choose to hear it: press Comms to open the list of messages and play the oldest one waiting, press it again for the next, or say "play messages". Each message in the list has a button to play it again. "Any messages" says how many are waiting and who from, "replay last message" plays the newest again, "show messages" opens the list, and "clear messages" (or the Clear Messages button) empties it.

Messages are spoken in their sender's voice, through a comms channel filter, and logged with who sent them. They are saved in `cache/comms.json`, keeping the last `comms.keep` (50).

## Missions

"What missions are there?" lists the missions in `missions/`. "Begin mission Ion Storm" accepts one (the name can be run together, as speech recognition sometimes does), and "abort mission" ends it. A mission plays out on the real ship: it travels with the ship's own navigation, the damage it does stays, and losing the hull loses the ship. Orders come over comms. The mission's own commands are answered first, and anything it doesn't know goes to the ship and the computer as normal. "Options", "orders" or "what should we do?" gives a hint for the current stage. Events in the mission are spoken when the computer is free, and you can answer without the wake word.

A mission is a JSON file of stages, with a `title`, a `description` for the list, and the `start` stage. Each stage can have:

- `enter`: actions run when the stage begins.
- `commands`: what it understands. Each has `heard`, a list of patterns over the words said, and `do`, its actions. The words are lower case, with apostrophes, punctuation, "the", "a", "this", "that" and "please" taken out. Commands are tried in order, the stage's then the mission's own, and the first whose pattern matches and whose `when` test passes is used. What a pattern captures can be used as `{1}`, `{2}` and so on.
- `every`: actions repeated every so many seconds, while a test passes.
- `watch`: actions run once when a test starts to pass, such as the ship arriving somewhere.
- `hints`: what "options" says.

The mission can also have its own `commands`, `every` and `watch`, which apply in every stage. Its `routines` are named lists of actions it can reuse, and its `limits` keep its values between a lowest and highest, such as `"stress": [0, 150]`.

A mission can add places to the star chart with `systems`, in the same form as `starmap/systems.json`, so its destination can be found, plotted and travelled to like any other. They are on the chart whether or not the mission is under way.

Speech recognition often misspells made-up names, such as "kalon" or "klon" for Kaelon. A mission's `aliases` give the other spellings of each name as patterns over whole words. These are put right before commands are matched, so the patterns only need the real name.

A mission's fixed lines are voiced when the server starts and kept in `cache/voice`, so they play without waiting for Piper. Lines that include values are kept the first time they are said.

Text can include values in braces: "Hull integrity at {hull} percent." Tests compare values with `is`, `below` and `above`. Value names can include other values in braces too, such as `sealed{deck}`. The ship's own values can be read by name:

| Value | Is |
| --- | --- |
| `hull` | Hull integrity, 0 to 100 |
| `shields` | Whether the shields are up |
| `weapons` | Whether the weapons are ready |
| `breaches` | How many hull breaches are open |
| `repairing` | Whether repairs are under way |
| `warp` | The warp factor of the course, or 0 |
| `system` | The system the ship is in, or nothing in deep space |
| `destination` | The system the ship is heading for |
| `orbit` and `docked` | The planet or station, if any |

The mission's own `values` hold the rest of its state. `set` and `add` can change the ship's `hull`, `shields` and `weapons` too.

The actions are:

- **`say`:** speak.
- **`message`:** a message over comms, `from` someone, in a `voice` set up in `piper.voices`. It waits in the comms list until it is played.
- **`sound`:** play one of the sounds in `src/sounds.ts`, in turn with what is said.
- **`effect`:** play a sound at once, without waiting for speech, such as weapons fire.
- **`play`:** play an audio clip by its file name, from `missions/`. Clips are kept out of git, as they're usually the show's own audio, so anyone running the mission needs to add them.
- **`set` and `add`:** change values.
- **`choose`:** set a value to one picked at random from a list.
- **`breach`:** `true` opens a hull breach on a random deck.
- **`routine`:** run one of the mission's routines.
- **`stage`:** move to another stage. Anything still due from the stage before is dropped.
- **`after`:** do something in so many seconds.
- **`if`:** do `then` or `else` depending on a test.
- **`alert`:** set the alert condition.
- **`screen`:** change what is ahead of the ship, as the main viewer shows it, until the mission ends or `"ship"` gives the ship's own view back. It also resets the magnification.
- **`viewer`:** `true` switches to the viewscreen, as "on screen" does, and `false` goes back to the log.
- **`end`:** `won` or `lost`. Losing destroys the ship.

`missions/ion-storm.json` is a short example.

### Main viewer

The Viewscreen button fills the main panel with the main viewer. It shows what is ahead of the ship, or a mission's scene while one is under way. "On screen" switches to it, and "off screen" goes back to the log. "Magnify" doubles the magnification, "magnify factor four" sets it, "zoom out" halves it and "normal view" resets it, up to `ship.maxMagnify`. Magnifying brings the subject to the middle of the view. A mission can have its own commands for these, and those come first.

The view is drawn in code from layers, named in the scene with `+` between them and drawn in that order. The ship's view is built from where it is. A mission can set a starting scene with `screen` at the top level, and change it with the `screen` action:

| Layer | Shows |
| --- | --- |
| `stars` | Stars drifting past |
| `warp` | Stars streaking past at warp |
| `starbase` | A space station |
| `planet`, `borg-planet` | A distant planet, or one the Borg have assimilated. `planet:K` draws a class K planet, and so on for each class |
| `orbit`, `borg-orbit` | The same seen from orbit, such as `orbit:J` |
| `world` | A nearer planet to the left, such as `world:M` |
| `sun` | The system's star in the corner, such as `sun:orange`: `yellow`, `orange`, `red`, `white` or `blue` |
| `anomaly` | An energy distortion |
| `wormhole` | An open wormhole |
| `conduit` | Inside a wormhole or conduit |
| `storm` | An ion storm |
| `borg-ship` | A Borg ship, closing in over twenty seconds |
| `beacon` | A flashing warning beacon |

For example, `"stars+borg-orbit+borg-ship"`. When hull integrity falls, the viewer shakes. If the shields took the hit, there's a blue shimmer and the shield impact sound. If they didn't, there's a burst of fire, an explosion and the damage alarm. Going to warp and dropping out of it have their own sounds too.

`missions/corvus.json` is a longer mission: orders from Admiral Picard to find a missing ship, a wormhole, an assimilated planet and a Borg attack, with hull breaches to seal, shield harmonics to rotate, hull stress on the way back, repairs before reporting in, and a beacon to finish. It plays the Borg hail from `star-trek-we-are-the-borg-lower-your-shield.mp3` in `missions/`, which you need to supply.

### Other voices

Characters in a mission can have their own Piper voice. `piper.voices` in `config.json` names each one, and `npm run fetch` downloads the admiral. Add more in `config.local.json` by name, such as `"voices": { "captain": "models/my-voice.onnx" }`, with its `.onnx.json` file next to it. Transmissions are played through a comms channel filter rather than the computer's. Extra voices in `models/` are kept out of git. A voice that isn't set up falls back to the computer's.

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
| screen | `scrshow` | a sidebar button or control is pressed |
| yellowAlert | `voy_redalert_2` | yellow alert |
| blueAlert | `voybluealert` | blue alert |
| redAlert | `tng_red_alert3` | red alert, played four times |

The `trekcore/` files come from [TrekCore](https://www.trekcore.com/audio/), where you'll find more. They're kept out of git, as they're the show's own audio. `npm run fetch` downloads every file named in `src/sounds.ts`, finding each one on TrekCore's audio page, and skips any already there; run it again after adding a sound. `npm run sounds` generates two placeholder WAVs, `acknowledge.wav` and `processing.wav`, if you'd rather not use them. To change a sound, edit the paths in `src/sounds.ts`.

## Testing

`npm test` runs the unit tests in `test/` with Node's test runner. They check which command each phrase goes to, the replies of the commands that don't need the model, authorisation, the navigation flow, and how the interface takes the wake word off what is heard. They run against a scratch config and scratch ship, comms and memory files in a temporary folder, with the clock mocked, so they never touch the live ship or need Ollama.

- `node scripts/eval-loop.ts <model>` runs whole conversations against a scratch copy of memory and checks what was saved and said, and how long it took. Add `+<answer model>` to test split mode, where a second model writes the replies.
- `node scripts/eval-tools.ts <model>` checks a model's first move (which tool, if any) for 20 requests.
- `node scripts/bench-models.ts [model ...]` measures how fast each tool-capable Ollama model reads our prompt and writes an answer.

## Voice

The voice is `models/en_US-fedcomp-medium.onnx`. To change it, point `piper.model` at a different Piper `.onnx` voice, with its `.onnx.json` file next to it.

If the voice says a name wrongly, add a respelling to `piper.pronounce` in `config.local.json`, such as `"pronounce": { "Worf": "Wharf" }`. It is merged with the project's own list in `config.json`. Each entry is matched whole and with the same capitals, and is replaced just before the text is spoken. A word joined to another by a hyphen or apostrophe is not matched, so `"X": "10"` changes "Rigel X" but not "X-ray". Try spellings by piping a sentence to `piper/piper.exe --model models/en_US-fedcomp-medium.onnx --output_file test.wav`.

The project's list includes Roman numerals from II to XX, so "Rigel IV" is said "Rigel four" rather than "Rigel Roman four", and "Rigel V" rather than "Rigel vee". I isn't listed, as it would also catch the I in "Can I", so places numbered one are named with a 1 on the star chart, such as Talos 1.

Sentences the computer says often, and what it will say on arriving at the end of a journey, are voiced ahead of time and kept in `cache/voice`, so they play without waiting for Piper. Arrival lines are voiced as the ship sets off, once any reply under way has been voiced, so they never hold one up.

To change how fast it speaks, set `length_scale` under `inference` in the voice's `.onnx.json`: higher is slower. It is currently 1.2; above 1.3 the voice starts to sound bad. The filter and echo added in the browser are set in `src/voice.ts`.

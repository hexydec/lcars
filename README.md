# Computer

An LCARS ship's computer that runs entirely on your machine. It listens for the wake word "computer", answers with a local LLM, speaks with a local voice, and keeps long-term memory as Markdown files.

- **Listening:** Firefox 160+ on-device speech recognition.
- **Thinking:** a phrase tree that carries out most commands without a language model, with small local models to recognise other ways of saying them, pick out what they need, look things up and talk.
- **Speaking:** Piper, shaped in the browser with a filter and short echo.

Replies are streamed. Each sentence is voiced as soon as the model finishes writing it, and plays while the next is still being generated.

## Requirements

1. **Node 22.18+**. The server runs its TypeScript directly with Node.
2. **An LLM server** with an OpenAI-compatible API that can answer in the shape of a JSON schema (`response_format`), such as Ollama. Set `llm.url` in `config.json`. `llm.model` summarises what is looked up and talks; `llm.extractModel` picks out the parts of commands and sorts questions. Both are `granite4:350m`, so it runs on almost anything; a larger `llm.model` talks better. `llm.replyTokens` cuts a reply off at that length, as a small model can repeat itself. Anything in `llm.options` is added to every request.
   - **openset-llm** in WSL2: fast CPU inference for the Bonsai models. Install it with the 4b model, then start it:
     ```
     curl -fsSL https://raw.githubusercontent.com/opensetlabs/openset-llm/main/get.sh | OPENSET_LLM_MODEL=4b bash
     openset-llm serve
     ```
     Set `llm.url` to `http://127.0.0.1:8080/v1`.
   - **Ollama**: set `llm.url` to `http://127.0.0.1:11434/v1` and pull `granite4:350m` for `llm.model` and `llm.extractModel`. `"keep_alive": "30m"` in `llm.options` keeps the model loaded, with its cache, for 30 idle minutes instead of Ollama's default 5. Use `-1` to keep it loaded indefinitely.

   When it starts, and whenever the chat prompt changes, the server sends the chat prompt to `llm.model` and loads `llm.extractModel`, so the first question doesn't have to wait for either.
3. **Ollama** for memory search and recognising commands, whichever LLM server you use. Setup pulls the embedding model, `mxbai-embed-large`, if Ollama is installed. Both use the same model: with two, Ollama swaps them in and out of a small GPU, which adds seconds to every question.
4. **Firefox 160 or later.** The first time you switch voice commands on, Firefox downloads its English speech model.

Setup installs [Piper](https://github.com/rhasspy/piper/releases) into `piper/`, choosing the release for your OS and processor. It also downloads the voice model into `models/`, next to its `.onnx.json` settings, which are in git, and the admiral's voice for missions from [piper-voice-models](https://github.com/dividebysandwich/piper-voice-models/tree/main/Picard). Paths in the `piper` section of `config.json` are relative to the project folder. On macOS and Linux the program is `piper/piper`, so set `piper.bin` to that in `config.local.json`.

### Private settings

Settings you don't want in git go in `config.local.json`, which is gitignored. Setup copies `config.local.sample.json` to start it. Fill in your home location for the weather, your calendar link, your authorisation code and your music folder. Its values are merged over `config.json` when the server starts, so it only needs the keys you're changing.

The **Setup** button at the bottom right of the screen opens a panel for the most common settings: the model, chosen from those the LLM server has, the ship's name, the music folder, the ship's decks and rooms, and the crew (see [Ship designer and crew manager](#ship-designer-and-crew-manager)). It saves them to `config.local.json`, and they take effect when the server restarts. `npm run dev` restarts it by itself.

### Memory banks

Your memory lives in `memory/`, which is gitignored, as it holds your ship, crew and everything the computer records. Setup copies `memory-sample/` to `memory/` to start. Then edit the ship and crew files in `memory/core/` to make it yours.

## Running

```
npm run setup
npm run dev
```

`npm run setup` installs the packages, copies `config.local.sample.json` to `config.local.json` and `memory-sample/` to `memory/`, downloads the sounds, Piper and the voices, pulls the embedding models for memory search and for recognising commands, and builds `dist/`. It skips anything already done, so run it again after an update.

Open the Vite URL in Firefox. Click **Voice off**, beside the command box, to switch on the microphone. It turns green and reads Voice on. Then:

- Say "Computer, what is the length of the ship?" as a single phrase, or
- Say "Computer", wait for the chirp, then give the command within 8 seconds.

The box at the bottom shows the command as it is heard, without the wake word. You can also type commands into it, without the wake word, and they work without the microphone.

The **Help** button, beside Setup at the bottom, shows what the computer can do, in sections: the basics, navigation, the viewer and sensors, the ship's systems, comms and missions, the library and personal things. Each section has a button for each of its features, showing what to say for it. Press a command to put it in the box, ready to change or carry out. The sections are in `src/help.ts`.

To cancel, press Escape, or **Cancel**, which takes the place of Execute while the computer carries out a command or speaks. This stops the command being carried out and anything being said. It also drops a request waiting for the authorisation code. While the computer is listening, you can say "cancel", "never mind", "belay that", "disregard" or "forget it" instead. The microphone is off while the computer works and speaks, so use the button or Escape then. Anything the command already did, such as writing to memory, stays done. **Sound on**, beside the status lamp in the top bar, mutes all of the computer's sound, and reads Muted while it does.

For production, run `npm run build` then `npm start`. The server then serves `dist/` on the port set in `config.json`.

### How commands are recognised

Most commands are carried out without the language model. `commands.json` holds them in three parts:

- **`fluff`:** words passed over at the start and end, such as "computer, could you" and "thank you".
- **`modes`:** a tree for each mode the computer can be in. Each level is a list of keywords, and the one matching furthest wins. It then leads to a command, or to the next level. Once a keyword has matched there is no going back.
- **`commands`:** each command's group. Where a command needs something from what was said, such as a destination, its `entities` name and describe each part. Its `examples` are other ways of saying it. `otherwise` names where it hands over when what it needs can't be found.

What is said goes through these steps, each a small job:

1. **The tree.** Most commands are recognised here, with the words after their keywords.
2. **The examples.** A sentence the tree doesn't know is compared with every command's examples. So is one that stops partway down a branch, such as "activate deflectors", but only with the branch's own commands. Each example is embedded with `commands.model` (`mxbai-embed-large`), and stored in `commands.index` so only new examples are embedded. The command with the nearest example is carried out when it scores at least `commands.minScore`. Otherwise the branch gives its reply, such as "Set what?", and anything else goes on to step 5. The server logs the nearest command and its score for each sentence, so a phrase that falls short can be added as an example. The self-destruct commands have no examples, so they are never carried out from a near match.
3. **The details.** A command reached by the tree reads what it needs from the words after its keywords. When those aren't enough, or it was recognised by its examples, `llm.extractModel` picks its `entities` out of the whole sentence. A part is only kept if at least half its words were said, as the small model sometimes makes things up.
4. **Hand-over.** A command that still can't find what it needs hands over to its `otherwise`. "Where is", "tell me about" and crew locations hand over to `look_up` when the name isn't on the star chart or aboard: it searches memory, then [Memory Alpha](https://memory-alpha.fandom.com/) (`memoryAlpha.url`), the Star Trek wiki, so the Star Trek universe comes first, then Wikipedia for the real world. Memory is used when a line scores at least `search.recallScore` against the question. Memory Alpha is asked once per question: its search gives the openings of the eight best matches, leaving out disambiguation pages and articles about the shows themselves. The article chosen is the one named what was asked about, as "Worf" is for "who is worf" (before "Worf (Colonel)"), or else the one whose first sentence is nearest the question. Wikipedia gives the opening of its best match. The `search.articleSentences` sentences nearest the question are kept, when the article is named what was asked about or the nearest scores at least `search.articleScore`; otherwise the next source is tried. A Wikipedia article that mentions Star Trek loses its sentences about it being fictional or acted, so the computer speaks of it as real. So Memory Alpha answers Star Trek questions, and a real-world question it has only a thin article on, such as the capital of France, goes on to Wikipedia. `llm.model` summarises what was kept, speaking of Star Trek as real. When none answers it, the command says what it couldn't find, such as "Unable to locate Remy."
5. **Questions.** A question the tree knows by how it starts, such as "what is", "who was", "explain", "how do you" or "what does … mean", is looked up the same way, about the words after it, so "how do you make wine" looks up "make wine". "Is …" and "are …" questions are only compared with commands that report, such as `ship_status` for "are the shields up". "Can we …" asks whether the ship is able to: "can we fire" gives `weapons_status`, "can we go to warp" gives `helm_status`, and "can we get to Vulcan" gives `distance`. So a question is never carried out as an order. When nothing answers a question of fact, the computer says "That information is not available." rather than guessing, as when a word was misheard.
6. **Anything else.** `llm.extractModel` sorts it into a question of fact, which is looked up the same way, or anything else, such as conversation, "why" questions and questions about the computer itself. Those are talked through by `llm.model`, which can't carry out commands itself. It is given the time, the ship's state and what memory recalls for it, and told the Star Trek universe is its reality, to state as fact only what it is sure of, and to ask for a misheard question to be restated.

## Memory

```
memory/
  core/   protected: you write these, the computer can only read them
  data/   maintained by the computer
```

- `core/index.md` is included in the chat prompt. Keep it short: it is re-read whenever it changes.
- Every exchange is recorded in `data/logs/YYYY-MM-DD.md` by the server, without involving the model.
- Put the computer's directives in `core/index.md`. Other reference files are found by memory search, so they needn't be listed.
- "Remember my favourite drink is tea" appends the note, with the date, to `memory.notes` (`data/notes.md`). The computer writes nothing else to memory but the logs.
- The protected folders are set by `memory.protected` in `config.json`. The server refuses to write inside them, or anywhere outside `memory/`.
- `data/logs/personal/YYYY-MM-DD.md` holds personal log entries (see below).
- `data/classified/` (`memory.classified`) is left out of memory search, so nothing in it is recalled or sent to a model.
- To correct a note, say it again, such as "remember my favourite drink is now coffee". The notes are dated, so the latest is the one to go by. To remove one, edit the file.

### Search

Memory is searched by meaning, so "favourite drink" finds "Favorite drink: Earl Grey" and "scared of beaming" finds "Afraid of transporters".

- Each line of every memory file is embedded with an Ollama embedding model. Pull it once:
  ```
  ollama pull mxbai-embed-large
  ```
- The vectors are kept in `cache/memory-index.json`. A file is re-embedded when its contents change, including when you edit it by hand. Delete the file to rebuild the index from scratch. It also rebuilds when you change `search.model`.
- Every question is searched automatically, and up to `search.recall` lines scoring at least `search.recallScore` are added to it. Lines from `core/index.md` are left out, as it is already in the chat prompt, and so are the logs.
- "What do you remember about the captain", and questions no command takes, search memory the same way, and `llm.model` summarises the answer from what is found.

## Weather and news

- **`weather`** reads current conditions and the forecast for today and tomorrow from [Open-Meteo](https://open-meteo.com/), which is free and needs no key. It also puts the readings up on the main viewer, over the ship's view, as a card each for now, today and tomorrow with an icon for the conditions. Each card comes up as its sentence is read, and any not read come up once the reply finishes. They stay until closed with the Close button or Escape, or until a transmission comes on screen. Set `weather.place`, `weather.latitude` and `weather.longitude` for your home in `config.local.json`. Only the coordinates are sent.
- **`headlines`** reads the latest `news.count` headlines from one of the RSS feeds in `news.feeds`. Say the feed's name, such as "the technology news"; the first is the default. Add any RSS feed under a short name, such as `"sport": "https://feeds.bbci.co.uk/sport/rss.xml"`.

## Other commands

Each is carried out on the server, without the language model. The names are those in `commands.json`, shown beside each reply.

| Ask about | Command | Source |
| --- | --- | --- |
| Sunrise, sunset, daylight, UV, the moon | `daylight` | Open-Meteo forecast; moon phase is calculated |
| Sea temperature, waves, tides | `sea` | Open-Meteo marine. Tide times are estimated from hourly sea level, so treat them as approximate |
| Your appointments | `calendar` | Your published Outlook calendar (below) |
| Sums and unit conversions | `calculate` | Built-in parser, no `eval`. Sums can be said in words, "twelve times seven", and converted with `<value> <unit> to <unit>` |
| People, places, things | `wikipedia` | Wikipedia search, then the opening sentences of the article (`wikipedia.sentences`) |
| The time, date and stardate | `time` | The server's clock |
| Timers and reminders | `set_timer`, `list_timers`, `cancel_timer` | Kept in `cache/timers.json` |
| A diagnostic of the computer itself | `status_report` | Processor, memory, storage, uptime, loaded models, voice, timers. Needs authorisation |
| Music | `play_music`, `search_music`, `music_status`, `pause_music`, `resume_music`, `next_track`, `previous_track`, `stop_music` | Your music folder (below) |
| Alerts | `set_alert`, `stand_down` | |
| A personal log | `start_personal_log`, `end_log` | |
| Notes | `write_memory`, `search_memory` | `memory.notes`, and memory search |
| The ship itself: when it was built, how many decks it has, its maximum warp and its captain | `about_ship` | Your ship and crew settings |
| Who the computer is, "who are you" or "what is your name" | `identify` | The ship's name |
| Whether the ship could set off, "can we go to warp": which drives are working, and anything holding it | `helm_status` | The navigation system, below |
| Moving, stopping, turning or pointing the ship | `set_course`, `all_stop`, `turn`, `orbit` and the rest | The navigation system, below |
| A place on the star chart | `locate_place`, `about_place`, `distance` | The star chart, then the look-up |

"What time is it", "what is the date" and "what is the stardate" give all three. They are also sent with everything the chat model talks through, with the ship's navigation state: where it is and what it is doing, any course laid in, what is ahead and on the main viewer, the nearest planet, sensor contacts, what is in the system, the shields and the damage report. Stardates use the Kelvin timeline format: the year, then the day of the year, such as 2026.356.

Requests to outside services send the `userAgent` from `config.json`. Wikipedia asks for a descriptive one with a contact URL.

### Calendar

In Outlook on the web, go to **Settings → Calendar → Shared calendars → Publish a calendar**. Choose the calendar and **Can view all details**, then copy the **ICS** link into `calendar.url` in `config.local.json`. Anyone with the link can read the calendar, so keep it out of git. Recurring meetings and Outlook's Windows time zone names are handled. `calendar.days` sets how far ahead the computer looks by default.

### Timers, reminders and alerts

The browser keeps a connection open to `/api/events`, and the server pushes timers, reminders, alert conditions and the personal log state through it. When a timer or reminder goes off, every open browser plays an alert tone and speaks it. If no browser is open, it is held and announced when one connects.

Red alert turns the interface red, flashes it and sounds the klaxon four times. Yellow alert turns it amber with a single tone. Both raise the shields if they are down, and the computer says only the condition, such as "Red alert." Standing down leaves them as they are. Say "stand down" or "cancel red alert" to return to normal. The pill at the top left of the screen sets the alert too: its green, yellow and red buttons each give the spoken order, standing down for green, and the current condition is lit, with the others dimmed. A mission's alerts and the warning entering a wormhole raise the shields the same way.

### Personal log

Say "Computer, begin personal log". After "Recording", everything you say is written word for word to `data/logs/personal/YYYY-MM-DD.md`, with the stardate and time. No wake word is needed and the model isn't involved. Say "Computer, end log" to finish.

### Music

Set `music.root` in `config.local.json` to your music folder. The server lists every `.mp3`, `.ogg`, `.opus`, `.flac`, `.m4a` and `.wav` file below it in the background when it starts, and again after 10 minutes. Titles, albums and artists are taken from the folder layout, `artist/album/01 - title.mp3`, not from tags.

- **"Play The Prodigy"** or **"play The Day Is My Enemy"**: words that name a folder queue every track in it, in order. Ask for it shuffled to shuffle.
- **"Play Destination Unknown"**: words that only match song titles queue just those songs.
- **"Pause the music"**, **"resume"**, **"next track"**, **"previous"**, **"stop"**, **"what's playing?"**: these go to `music_control`.

The **Audio** panel shows what's playing. It has a position bar, transport buttons, volume, a search box (**Play** or **Shuffle**) and the queue. Click a track to jump to it. Music plays in the browser, streamed from `/api/music/file`. It is turned down while the computer waits for a command or speaks. Every open browser follows the same player.

### Crew locations

"Where is Nova?", "Where's the captain?", "Who is on the bridge?" and "Where is everyone?" are answered from the crew in the config, without the model. The ship's schematic opens on the deck of the first room named, with each room someone is in flashing and their names on it, until another panel is shown. Each crew member has a name, a rank, a bio, their quarters and a schedule. Each schedule entry puts them in a place from one time to another on the days ticked. The place is a room on the ship, their own quarters, or not on board. An entry that passes midnight belongs to the day it starts on. Entries are checked in order. Outside them all, a person is in their quarters, or not on board if they have none.

A person can be named by their full name, first or last name, rank, or rank and last name, such as "Commander Patel". When several people match, as "lieutenant" might, they are all given, and the longest name said wins. The decks, rooms and crew are also given to the model in the chat prompt, so it can answer "who is the captain" or "what is on deck 2".

### Ship designer and crew manager

The **Setup** panel has three pages:

- **General:** the model, the ship's name and the music folder.
- **Decks:** the ship designer. Add decks, numbered from deck 1 at the top. On each deck, add rooms: bridge, engineering, galley, astrometrics, holodeck, Ten Forward, cargo bay, quarters, bathroom or toilet, each small, medium or large. For quarters, tick who sleeps there. Every deck has a turbolift at its centre, so it isn't added as a room.
- **Crew:** each crew member's name, rank, bio and schedule.

Save writes them all to `config.local.json`, under `ship.decks` and `crew`. The defaults in `config.json` are a sample ship, the USS Kestrel. The **Ship** button on the sidebar shows the schematic: a schematic of the ship with its decks in the saucer, and the plan of the deck you pick. The schematic is labelled: each deck with its rooms, and the parts of the ship your rooms don't go in, such as the warp core and computer core in the engineering hull. It follows the ship's condition. A knocked-out warp drive, impulse engines or sensors flash red where they are drawn: the warp coils and core, the impulse engines, and the deflector dish. A breached deck flashes red too, and its label says so. Under the schematic, a status board gives the hull integrity, plating and shields, and whether each system is online, offline or being repaired. Click a deck, or its label, to see its plan. The plan is an oval deck with the turbolift at the stern and a straight corridor across to the bow. The rooms line both sides of the corridor, clockwise from the turbolift (along the top, then back along the bottom), each taking a share of the floor by its size. A small room only goes halfway out, and its larger neighbour on the same side takes the space behind it.

### Self-destruct

"Computer, initiate self-destruct sequence, command authorisation <code>" starts it. It always needs the authorisation code. Give the code in the same command ("..., command authorisation Picard four seven alpha"), or wait for "Authorisation required." and give it then. The music stops, the red alert klaxon sounds, and the computer warns once that the sequence has begun. The interface then locks to a countdown of `selfDestruct.minutes` (5 by default). Every other command is refused until "Computer, cancel self-destruct", which needs the code again. If the countdown runs out, the ship is destroyed, as described under [The ship](#the-ship).

### The ship

The ship has a position on the star chart, a course, shields, a hull, and a main viewer. All of it is handled without the model, and saved in `cache/ship.json`, so it is where you left it when the computer restarts. A new ship starts docked at `ship.start` (Earth Spacedock). Delete the file to start again.

**Navigation.** The helm needs a destination, a speed, and "engage". Give them together, "set a course for Vulcan, warp 8, engage", or one at a time: "set a course for Vulcan", then "warp 8", then "engage" (or "make it so"). The helm keeps what it has been given, so "engage" alone asks "Please specify a destination" or "Please specify a warp speed" for whatever is missing. A course can name a system, a planet, a station or a wormhole, and "take us home" heads for Earth Spacedock. Other names a place goes by, and the ways it is misheard or mistyped, such as "vlucan", are its `aliases` in the star map. "Engage" with no speed given goes at `ship.cruisingWarp` (6) between systems, and on a hop at `ship.systemWarp` (1) within a system, or at full impulse to somewhere within half a unit, such as a station in orbit of the planet the ship is at. Orbiting, docking and choosing a planet at the edge of a system go the same way.

If the course named a planet or station, the ship drops out of warp a little short of it and carries straight on at full impulse. It goes into orbit of a planet when it gets there. At a station it holds position a quarter of a unit short, until told to dock. If it named only the system, it drops out at the edge of the system, and the computer lists its planets and stations and asks "Which planet?" (or "Which destination?" where there are stations). Answer with a name, "the second one" or "planet 3", and the ship goes there at full impulse. The question stays open for two minutes while you give other orders, until you answer it, leave the system or say "cancel". "All stop" drops out of warp into deep space.

Every journey runs to the same timeline on the computer core and the main viewer. The ship turns to its new heading first, taking longer the further it turns. At warp it then gathers speed for 1.4 seconds and jumps, and only then leaves the system, with the warp sound. "All stop" before the jump leaves the ship where it was. The engines hum from the moment the ship engages until it arrives, quietly, and quieter still while the computer is busy with a command. The hum rises as the ship gathers speed and goes to warp, and falls as it drops out, in step with the stars on the viewscreen. It is generated in the browser, `src/hum.ts`, as noise shaped to the spectrum of TNG's engine sound.

Between systems the speed is a warp factor, "warp 6", "warp nine point two" or "maximum warp", up to `ship.maxWarp`. It can be put many ways, such as "set speed to maximum warp", "go to warp 8" or "increase to warp 9". Under way, a new speed alone, such as "warp 9" or "half impulse", changes speed at once on the course, from where the ship is, with no need to engage again. Within a system it is "full impulse", "half impulse" or "one quarter impulse", for getting close to planets. A warp factor within a system makes a short hop: the ship jumps to warp, drops out a little short of the planet or station, and goes on at full impulse. Full impulse is `ship.impulseSpeed` (0.3) units of the system each second, half impulse half that, and one quarter impulse a quarter, so the further the planet, the longer it takes. Planets lie one unit apart, the first one unit from the star.

Travel takes `ship.secondsPerDay` (15) real seconds for each day of ship time, so 16 light years to Vulcan at warp 8 takes about 6 days, or a minute and a half. Speed rises with the warp factor to the power of ten thirds, so warp 9.2 is about 1,630 times the speed of light. Warp 1, the speed of light, is four times full impulse, and the same warp factor covers ground as fast within a system as between systems, so a hop at maximum warp is over in an instant. The computer speaks journeys in ship time.

**Orbit and docking.** "Standard orbit" orbits the system's main planet, and "orbit Mars" a named one, at once, at full impulse. "Break orbit", "dock", "dock at Spacedock" and "undock". "Dock" alone docks at the nearest station, such as the one the ship is holding position near. Leaving can name the station, as in "leave Spacedock", "depart Deep Space 9" or "undock from the station". The computer refuses if the ship is docked somewhere else. Orbiting or docking somewhere in another system lays in a course there, to give a warp speed and engage. A course laid in by "dock at" docks on arrival; any other course to a station holds position near it.

Every station has a docking bay beside it: a bulkhead above and one below, open at both ends and at the sides, held apart by pillars, with floodlights, guide lights down its deck, and struts across to the station. It runs along the station's orbit, with the station ahead and to the right of a ship berthed in it. Docking, the ship keeps the station ahead as it comes in and lines up behind the bay, taking at least five seconds however near it starts. It then glides in over 16 seconds, turning to face along the bay, and comes to rest in the berth before "Docking complete." It faces along the bay while docked. Leaving, it glides out through the open front for eight seconds before turning to its course, and "undock" glides it out the same way to rest clear of the bay. The computer core tracks where the ship is and which way it faces throughout. Docked, it is in the berth, facing along the bay. Leaving, its course begins clear of the bay's front. Docking, its course ends at the line-up point behind the bay, and it is put in the berth on arrival. The viewer shows the ship where the core says it is, so turning, reporting and the view always agree. The timings are `berthing` and `unberthing` in `shared/motion.ts`. Where the bay, berth, line-up and clearing points lie is in `shared/dock.ts`, used by both the core and the viewer.

Stations are drawn after the kinds Starfleet uses, each set by `look` in `starmap/systems.json`, or by its kind when it has none:

| Look | Drawn as | Stations |
| --- | --- | --- |
| `spacedock` | The Spacedock type: a great domed head with rows of windows round its rim, on a long stem with a ring of offices, a bulb at its foot, and masts above and below. The default for starbases | Earth Spacedock, Starbase 11, 12, 74, 133 and 375 |
| `drydock` | An open frame of girders with work lights and an office block on top. The default for shipyards | Utopia Planitia Fleet Yards, Starbase 234, First City orbital dock |
| `regula` | The Regula type science station: a tall core with pods out to each side at two levels, an observatory dome and a mast. The default for other stations | Regula 1 |
| `k7` | The Deep Space Station type: a core with a domed top and a shuttlebay at its foot, and three arms out to pods, slowly turning | Deep Space Station K-7 |
| `jupiter` | Saucers stacked on a spine, with antennae below | Jupiter Station, Vulcan Space Central |
| `ring` | A ring station in a rust brown hull: a core, an inner ring and a docking ring joined by bridges, and pylons curving up and down, slowly turning | Deep Space 9 |

The drawings are in `src/stations.ts`.

**Approaching.** "Move closer to the wormhole", "take us closer to Mars", "approach Deep Space 9" or "investigate the anomaly" moves in on something. Approaching a planet enters orbit, as above. A station, a wormhole, or a sensor contact, such as an energy signature, is approached at full impulse (or a speed given, as in "approach the anomaly at half impulse"). The ship holds position a quarter of a unit short of it, so it fills a good part of the viewer, without entering a wormhole or docking. "Move closer" alone approaches the contact in the system. "Set a course for the anomaly" approaches a contact too.

**Going through.** "Go through the wormhole", "take us into the Bajoran wormhole" or "enter the conduit" goes into a wormhole's mouth: at once in the system the ship is in, or as a course laid in from elsewhere, with a speed and "engage" as for any course. "Take us into the Vulcan system" is a course there. The computer refuses to fly through a star, which the ship would not survive, or through a planet, a station or a sensor contact. "Go into orbit" orbits, as above.

**Turning.** The viewer faces the way the ship is heading, so the ship turns to see what is around it. "Turn to port", "turn to starboard", "rotate 45 degrees to port", "come about" or "turn around" turn it where it is. A turn by degrees alone is to starboard, and with no angle it is 90 degrees. "Turn to face Mars", "face the star" or "point us at the anomaly" turns it towards something in the system. "Show the planets on screen" turns it to bring as many of the system's planets into view at once as it can, and says which. "Show Mars on screen", "put the wormhole on screen" or "show me the star" turns to that, with the viewer on and filling the main panel. The ship doesn't turn while it is under way, docked or inside a wormhole.

**Planets by kind.** "Set a course for the planet" goes to the nearest planet in the system the ship is in, and "the class K planet" to the nearest planet of that class. These work wherever a planet can be named, as in "orbit the class M planet" or "approach the planet".

**Where things are.** "Where are we", "ETA", "how far is Romulus", "how long to Qo'noS at warp 9", "nearest starbase", "what systems are nearby", "scan" or "list planets" for the system the ship is in, which adds its sensor contacts and anything a mission adds, "what planets are in the Bajor system", and "tell me about Andoria". "Where is Vulcan" says how far away it is and the system it is in, and opens the star chart with the system selected and in the middle, and the planet, station or wormhole marked in its details.

**Ship's systems.** "Status report", "ship status" or "systems report" gives the alert condition, where the ship is and how fast it is going, any course laid in, the shields and how much energy they hold, the weapons and the damage report, with no authorisation needed. "Raise shields", "shields up", "lower shields" and "shields down". "Weapons status", and "fire", which needs a target. "Damage report". "Divert power to structural integrity" (or "reinforce structural integrity") and "structural integrity off".

**Damage.** Everything that strikes the ship, such as a wormhole's forces, hits it with an amount of energy, worked out the same way whatever it comes from, in `server/ship/damage.ts`:

- **Shields.** Raised, they absorb hits until the energy they hold, `ship.shieldCapacity`, runs out, when the computer warns "Shields have failed." They recharge at `ship.shieldRecharge` a second once the ship hasn't been hit for `ship.shieldDelay` seconds. Lowered, or with the shield generator knocked out, the whole hit gets through.
- **Hull plating.** What gets through is reduced by the plating, by `ship.plating` (a half) when it is whole. Each hit wears it, so the next does more damage.
- **Structural integrity field.** While power is diverted to it, it takes `ship.integrityProtection` (a half) off what the plating lets through.
- **Hull integrity.** What is left weakens the hull, `ship.hullStrength` energy taking it from whole to failing. The computer warns below 50 and 25 percent.
- **Breakdowns.** A hit that weakens the hull may breach a deck or knock out a part: the warp drive, impulse engines, weapons, shield generator, sensors, communications or structural integrity field. The chance rises with how hard the hit is and how weak the hull already is, by `ship.failureChance` for each percent it takes. Breaches are twice as likely as any one part.

A part knocked out stays out until it is repaired. Without the warp drive or impulse engines, the ship drops out of warp or stops, and the helm refuses to go at that speed. A wormhole's pull still draws the ship in. Without the shield generator the shields fall and can't be raised. Without sensors there are no scans, without communications a hail can't be answered, and without the structural integrity field its power is lost. Below `ship.weaponsMinimum` percent hull the weapons go offline too.

**Repairs.** Each open hull breach vents `ship.ventDamage` percent of the hull every `ship.ventSeconds` seconds. "Seal deck 3" and "seal all breaches" put force fields over them. "Send repair crews" restores `ship.repairRate` percent of the hull and of the plating each second, once every breach is sealed, and brings each part knocked out back in turn, one every `ship.systemRepairSeconds` seconds. Docking at a starbase seals every breach, and repairs the ship at `ship.dockRepairRate` percent a second, bringing parts back twice as fast. Either way, the computer says as each part comes back, and when repairs are complete.

If the hull fails, or the self-destruct countdown runs out, the ship is destroyed. Once anything being said has played, it explodes across the whole screen, leaving a blank screen and a note that the ship was destroyed. A ship that is boarded is captured, and goes straight to the note. Either way, the ship stays lost, even if the page is reloaded, and every order is refused until you press Restart or say "restart". Starfleet then commissions a new ship at `ship.start`.

**The journey.** Once a course is laid in, the top row shows where the journey begins, the way to where it is bound, the speed, and how long it will take, in ship time at warp and real time at impulse, with an Engage button that engages it as the order would. Under way, the ship moves along the way and the time to arrival counts down. The ship moves along as the main viewer does, through every leg, such as a warp hop and the approach at impulse after it, and a change of speed on the way carries on from where it is.

**The top bar** always shows the ship's speed, the shields and how much energy they hold, the weapons, and how operational the ship is, which is its hull integrity from 0 to 100 percent. Hover over it for worn plating, breached decks, parts knocked out, the structural integrity field and repairs under way. The mission under way, if any, is shown there too.

**Displays.** The main viewer fills the main panel when the computer starts, and the Log button shows the conversation instead. The Viewscreen button brings the viewer back, and the Star Chart button shows the chart. "Show star chart", "close star chart" and "show viewscreen" or "show viewer" do the same by voice. "On screen" also brings the viewer back, switching it on if it was off. "Off screen", "magnify", "magnify factor four", "zoom out" and "normal view" are described under [Main viewer](#main-viewer). The viewer is a camera on the front of the ship, moving through space as the ship does, at its real speed, over one field of stars that streak past at the ship's speed and sweep across as it turns. The streaks are longer the higher the warp factor. Every star, planet, station, wormhole and sensor contact of the system the ship is in, has left or is bound for is where it really lies, at the size it really appears. A wormhole stays closed until the ship comes within two and a half units of it. It then opens over eight seconds, and closes over three once the ship moves away again. So whatever you can see grows as the ship nears it and shrinks as it leaves, however fast it goes, and anything too far off to see comes into view once the ship is near enough. In orbit the planet is below, facing the way the ship came in, and when docked the ship is inside the station's docking bay, with the station ahead and to the right. A journey plays as one movement:
- **Turning:** the ship swings round to its new heading first, with the stars sweeping across and whatever was ahead moving off to the side.
- **Moving off:** anything near grows and passes under the camera as the ship leaves it behind.
- **Going to warp:** the ship gathers speed and jumps to warp with a flash, then builds up from impulse to warp speed over a second or so. Anything near rushes away, and the stars stretch into streaks as it speeds up. At warp 1 the system slips away behind; at maximum warp it is gone in a moment.
- **Dropping out:** the ship sheds speed at a steady rate down to impulse, which takes about a second from warp 1 and about seven from maximum warp, and the streaks shorten with it. Planets come into view over its last few seconds, and the one it is bound for grows steadily as it slows, and on into orbit at impulse.
- **Arriving:** the planet grows as the ship comes in at impulse, and settles into orbit below. A station stays ahead as the ship lines up behind its docking bay, then the ship glides into the bay.

Each planet and station has its own place in its system, so a course within a system has a direction too.

The star chart shows each power's territory, every system, with starbases boxed and wormholes ringed, the ship, and its course. Drag to move around, scroll to zoom, and click a system for its planets, stations, wormholes and description. "Set course for the system" lays in a course to its edge, and the "Set course" button by each planet, station or wormhole lays in a course straight there, as the order would. The course then waits in the top row for a speed, or the Engage button. "Centre on ship" brings the ship back into view, and the chart follows the ship by itself when it leaves the view, as through a wormhole, unless you have moved the chart away from it.

**Wormholes.** A wormhole is a place in a system, like a station: "set course for the Bajoran wormhole", or "the wormhole" for the nearest. Arriving at its mouth takes the ship in, and it emerges from the other mouth in another system. Going in at impulse, the ship is sucked in over the last six seconds. As it begins to be, the computer says "Yellow alert. Warning: hull stress has exceeded 400 kilodynes." and goes to yellow alert, which raises the shields, unless the ship is on alert already. On alert already, it only warns of the hull stress, adding "Recommend raising shields." when they are down. The warning is voiced as the course is set, so it plays at once, and it is over before the ship enters. The alert stays until you stand down. Nothing is said as the ship enters. The ship goes on, speeding up to six times as fast as it plunges into the mouth. The viewer shakes as it is drawn in, gently at first and harder the nearer it comes to the mouth. From close by, it takes at least seven seconds, drifting in as the vortex grows before the plunge. On the viewer, the passage is a journey at maximum warp. The ship is at full warp from the moment it enters, and rings of light rush past down the conduit the whole way through, at the speed the stars would. They slow with the ship as it drops out of warp. The conduit winds on the way, but its far end is always straight ahead. Near the far end, no more rings come, and the conduit ends in an opening onto the far system's stars, which grows until the ship is out in normal space. The far mouth isn't drawn. The engine hum carries on through the passage, rising and falling with the ship's speed. The wormhole's sound plays as the ship enters. A rushing roar fills the conduit after it, surging and ebbing, and dies away as the end comes into view. Like the hum, the roar is generated in the browser from a spectrum, in `src/hum.ts`, so it never audibly repeats. The ship comes to rest a quarter of a unit past the far mouth, facing into the system, towards its main planet, or its star when it has none. A hidden wormhole's signature, such as "the anomaly", still finds it once it is on the chart. The Bajoran wormhole, by Deep Space 9, leads to the Idran system in the Gamma Quadrant, seventy thousand light years away. A course to somewhere a wormhole is the way to, such as Earth from Idran, is refused with the wormhole to take. Inside, the helm can't change course.

A hidden wormhole can have a `signature`, which the sensors detect as a contact at its mouth until it is found: its `name`, other names it goes by as `aliases`, and a `description` for scans. Approaching the signature approaches the wormhole. The viewer draws the wormhole itself, as it does any other, not the signature. With a `pull`, in the system's units, it opens when the ship comes that near its mouth, moving or not, whether it is hidden or on the chart. The ship turns towards the mouth without stopping and is drawn in, easing from the speed it was going to 0.15 impulse, then speeding up into the mouth, about eleven and a half seconds from a unit out. The computer gives the same warning and yellow alert as for any wormhole, as the pull catches the ship. The helm can't stop it or change course while it is drawn in. Until the ship comes out of the far mouth, the computer calls it by its signature's name, such as "the anomaly". It is then added to the chart by its own name, with the system it leads to when that was hidden too. Coming out of the other mouth, the ship comes to rest a quarter of a unit beyond this pull, so it isn't drawn straight back in. The Corvus conduit's signature is the anomaly, and its pull is one unit, so it is never set off just by arriving in the system.

### The star chart

`starmap/systems.json` holds the chart: about 60 systems placed by hand, in light years from Sol, with east to the right and north up. The Klingon Empire is to the north-east, about 112 light years to Qo'noS. The Romulans are north, beyond the Neutral Zone. Bajor and the Cardassians are to the south-west. Systems named after real stars, such as 40 Eridani for Vulcan, are about their real distance from Earth. The rest are placed where the shows suggest.

Each system has a `name`, `aliases` (other names, and how speech recognition might hear them, such as "kronos"), `x` and `y`, the `power` it belongs to, its `star` colour, a `description`, its `planets` with their class, and any `stations`. Planets and stations can have `aliases` too, such as "marse" for Mars. A planet can be a `moon` of another, and `assimilated` by the Borg, which is how the viewer draws it. `main` names the planet ships orbit when none is named, which is otherwise the first class M planet. Station `kind` is `starbase`, `station` or `shipyard`, and `orbit` names the planet a station is in orbit of. `powers` gives each power's colour on the chart.

A system's `wormholes` are the mouths in it. Each names the system its other mouth is in with `to`, and how long the ship takes to pass through from it in `seconds`. Its `look` sets how the viewer draws it: `vortex`, the swirling mouth, which is the default, or `anomaly`, an energy distortion of turning wisps and sparks. Either is closed and unseen from afar, opens as the ship comes within two and a half units, and closes again once it is further off. Its `damage`, such as `{ "power": 25, "every": 3 }`, is the energy its forces strike the ship with and how often, in seconds, while it is drawn into that mouth and passes through from it, as any hit does. The Corvus conduit strikes the same both ways, which full shields ride out, but a ship already damaged coming back may need power diverted to the structural integrity field. The Bajoran wormhole is stable and has none. Both mouths share the wormhole's `name`, and each lists its own in its system, so a wormhole can take longer one way than the other, and have its own `aliases` at each end, such as "gamma quadrant" at Bajor.

Places a mission needs are on the chart too. Those it discovers are marked `undiscovered`, a whole system or one wormhole. They are hidden from the chart, courses and scans until the ship finds them, by coming out of a wormhole into the system or by a mission's `discover` action. A hidden wormhole's mouth is still there on the viewer, opening as the ship comes near like any other. Once found, they stay on the chart, kept in `cache/discovered.json` (`starmap.discovered`). Delete it to hide them again.

The planet classes used are B (geothermal), D (planetoid or moon), H (desert), J (gas giant), K (adaptable), L (marginal), M (Earth-like), N (reducing), O (ocean), P (ice) and Y (demon). The viewer draws each one differently. The names and classes come from the shows and from [STAPI](https://stapi.co/), the Star Trek API built from Memory Alpha. Where those don't give a class, it is a best guess.

Names such as Qo'noS can be given a pronunciation in `piper.pronounce`, as `config.json` does for Qo'noS, Ty'Gokor, T'Khut, H'atoria and Bajor. A name is matched whole and with its capitals, so a form such as Bajoran needs its own entry.

### Vessels

`starmap/vessels.json` lists the other ships that can be out in space. A mission brings them in with its `vessel` action, and each then runs its own program: the mission doesn't fly it, fire for it or speak for it. A vessel is a sensor contact while it is there. Scans list it, and "show the Borg cube on screen", "face the vessel" and "approach the courier" find it. The main viewer draws it where it really is, closing in on the ship and following it about the system. Magnifying centres on a vessel in view. A vessel never leaves its system, so going to warp or through a wormhole leaves it behind.

Each vessel has:

- **Names:** its `name`, its `aliases`, and a `description` for scans.
- **Look:** a `look` for the viewer (`cube` or `courier`), and its `size`, its radius in the system's units.
- **Speed:** its `speed`, as times the ship's full impulse.
- **Build:** how it takes a hit, as `build`, in the same terms as the ship (see `ship` in `config.json`), so the same damage model applies to both.
- **`program`:** `hostile` or `messenger`.
- **`hail`:** a message `from` someone, with its `text` and a `voice`, which it sends once it closes in. A `clip` from `missions/` plays in place of the words, which are spoken only when the clip isn't there. The Borg cube's hail plays `borg-hail.mp3`. A mission can give a vessel a hail of its own.
- **`lines`:** what the computer says as it fights. These lines are `firing`, `impatient`, `locking`, `boarding`, `adapted`, `immune`, and `hailed`, its answer when hailed. Each has a plain default.

A hostile vessel also has:

- **`weapons`:** their `power` and how often they fire, `every` so many seconds, their `range` in units, the `sound` of a shot, and the `beam` colour as red, green and blue.
- **`adapts`:** how far it adapts with each shot to the ship's `shields`, and to the ship's `weapons` with each hit it takes, as shares of one.
- **`boards`:** how near it beams aboard from.
- **`patience`:** how long it waits after its hail is answered.

A hostile vessel closes in to four times its own radius from the ship and hails it. It acts `patience` seconds after the hail is answered, or half as long again after hailing when no one answers. From then on it attacks as often as its weapons fire, while the ship is within their range:

- **Shields down:** if they are lowered, knocked out or empty while the ship is within its reach, it warns that it is locking on to the crew. On its next shot, if they are still down, it beams aboard and the ship is captured.
- **Shields up:** it fires, and the hit goes through the damage model like any other. Each shot the shields take, it adapts further to their frequency. That share of each hit passes through them to the hull, though they still spend their energy on all of it. It says so once it has adapted past 60 percent. "Rotate shield harmonics" undoes it.

The ship's weapons work the same way in reverse:

- **Firing:** "Fire phasers" (`ship.phaserPower`) or "fire photon torpedoes" (`ship.torpedoPower`) hits the nearest vessel within `ship.weaponsRange`, or the one named, as in "fire at the Borg cube". Firing on a hostile vessel makes it attack at once.
- **Adapting:** a vessel adapts to the weapons with each hit until they do nothing. "Remodulate phasers" undoes it.
- **Destroying:** one whose hull fails explodes on the viewer.

"Hail them" puts a vessel's waiting hail on screen. Otherwise the vessel answers with its `hailed` line.

A messenger closes in, hails, and holds near the ship until the mission sends it away with `dismiss`, when it goes to warp.

### Phenomena

`starmap/phenomena.json` lists what can drift through space, such as an ion storm. A mission brings one in with its `phenomenon` action. It then drifts on its own: the mission doesn't move it or make it strike the ship. A phenomenon heads for where the ship was when it appeared, or the system's star if the ship is elsewhere. It drifts in a straight line, through and on past that point as far again, then it is gone. Moving the ship out of its path at impulse avoids it. While it is there, it is a sensor contact, so scans list it and "show the ion storm on screen" finds it. The main viewer draws it where it really is, as a cloud ahead that grows as it nears. Once the ship is inside, the view is surrounded by it. Magnifying centres on a phenomenon in view, after a vessel.

Each phenomenon has:

- **Names:** its `name`, its `aliases`, and a `description` for scans.
- **Look:** a `look` for the viewer (`storm`), and its `radius` in the system's units.
- **Speed:** its `speed`, as times the ship's full impulse.
- **`damage`:** the `power` of the hit it strikes the ship with while the ship is inside it, at once and then `every` so many seconds. The hit goes through the damage model like any other, so the shields take it while they hold.
- **`lines`:** what the computer says as it engulfs the ship (`engulfing`) and once the ship is clear of it (`passed`). Each has a plain default.

### Authorisation

The commands listed in `auth.commands` (`status_report` by default) need your authorisation code. When you give one of those commands, the server holds the request and the computer says "Authorisation required." Say or type the code within 20 seconds. The input box masks it, and it isn't shown in the log, saved in the history, logged or sent to the model. Then:

- **Correct code:** the held request carries on. The code authorises that one request only, so every protected command asks for it again.
- **Wrong code:** "Authorisation code rejected." You can try again.
- **`auth.attempts` wrong codes:** access is locked for `auth.lockoutMinutes`.
- **"Cancel":** drops the request.

The code is checked against `auth.codeHashes` in `config.local.json`, a list of accepted codes. Each is the SHA-256 of the code in lower case, with spaces and punctuation removed and spoken numbers turned into digits. So "Picard Alpha 1" and "picard alpha one" both become `picardalpha1`. To set a new code:

```
node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" picardalpha1
```

Numbers can be said or recognised in any mix of words and digits, such as "2 hundred and 47". Speech recognition may drop or mishear words it doesn't know, such as surnames, so the code is also tried without its first word. Add that shorter form as a second entry in the list to accept it.

This is for fun, not security. Anyone with access to the machine can read the files.

## Comms

Transmissions arrive as hails, from Starfleet Command and the characters in a mission. When one arrives, the computer says "Incoming transmission from Admiral Picard", and Incoming blinks in the top bar until it is answered. Say "on screen", "answer", "open a channel" or "put it through", or press Incoming. The main viewer comes up and shows the Starfleet emblem with who it is from while the message plays. Answering comes before a mission's own commands, so "open a channel" answers a hail rather than starting one. With nothing waiting, "hail them" or "open hailing frequencies" hails the nearest vessel, as described under [Vessels](#vessels).

"Any messages" says how many are waiting and who from, "replay last message" puts the newest on screen again, and "clear messages" forgets them all. Messages are spoken in their sender's voice, through a comms channel filter, and logged with who sent them. They are saved in `cache/comms.json`, keeping the last `comms.keep` (50).

## Missions

The Missions button in the sidebar lists the missions in `missions/`, with a Begin button for each, and Orders and Abort for the one under way. "What missions are there?" or "show missions" opens the list and reads it. "Begin mission Ion Storm" accepts one (the name can be run together, as speech recognition sometimes does), and "abort mission" ends it. A mission plays out on the real ship: it travels with the ship's own navigation, the damage it does stays, and losing the hull loses the ship. Orders come over comms. The mission's own commands are answered first, and anything it doesn't know goes to the ship and the computer as normal. "Options", "orders" or "what should we do?" gives a hint for the current stage. Events in the mission are spoken when the computer is free, and you can answer without the wake word.

A mission is a JSON file of stages, with a `title`, a `description` for the list, and the `start` stage. Each stage can have:

- `enter`: actions run when the stage begins.
- `commands`: what it understands. Each has `heard`, a list of patterns over the words said, and `do`, its actions. The words are lower case, with apostrophes, punctuation, "the", "a", "this", "that" and "please" taken out. Commands are tried in order, the stage's then the mission's own, and the first whose pattern matches and whose `when` test passes is used. What a pattern captures can be used as `{1}`, `{2}` and so on.
- `every`: actions repeated every so many seconds, while a test passes.
- `watch`: actions run once when a test starts to pass, such as the ship arriving somewhere.
- `readings`: what a scan of a system adds while the stage is under way, by the system's name, such as `"Corvus": "Her warp trail ends at the anomaly."`. A scan only says it in the system the ship is in, after the system's planets and sensor contacts.
- `hints`: what "options" says.

The mission can also have its own `commands`, `every` and `watch`, which apply in every stage. Its `routines` are named lists of actions it can reuse, and its `limits` keep its values between a lowest and highest, such as `"stress": [0, 150]`.

The places a mission goes are in `starmap/systems.json`, so they can be found, plotted and travelled to like any other. Those it discovers are marked `undiscovered`, as described under [The star chart](#the-star-chart). A mission lists them in `hidden`, so they are hidden again when it starts and can be found again each time it is played. What is there, such as a wormhole's energy signature and its pull, belongs on the chart. The mission only reacts to it, such as by watching for `pulled`.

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
| `approaching` | The sensor contact the ship is approaching, if any |
| `range` | How far the nearest sensor contact in the system is, in the system's units. A planet's orbit is one unit further out than the one inside it |
| `pulled` | The hidden wormhole drawing the ship in, if any |
| `transit` | The wormhole the ship is passing through, if any |
| `orbit` and `docked` | The planet or station, if any |
| A vessel's name, such as `Borg cube` | What it is doing: `approaching`, `hailing`, `answered`, `holding`, `attacking`, `leaving` or `destroyed`. Once it is gone, it stays at how it ended until the mission ends |
| A phenomenon's name, such as `ion storm` | What it is doing: `approaching`, `engulfing` the ship, or `passed`. It is `passed` once the ship is clear of it, and stays so once it is gone, even if it missed the ship |

The mission's own `values` hold the rest of its state. A mission can read the ship's values but not change them. Damage comes from what it brings in, such as vessels and phenomena, and from places on the chart, such as a wormhole's conduit.

The actions are:

- **`say`:** speak.
- **`message`:** a hail, `from` someone, in a `voice` set up in `piper.voices`, or played as a `clip` from `missions/` when that file is there, which waits to be answered. Its `answered` actions run when it is, if the stage that sent it is still under way, so a mission can give you time after a message before acting on it.
- **`record`:** record a message `to` someone. The main viewer shows "Recording transmission" and who it is to, and the next thing said is the message: it runs `do` with the message as `{1}`, and the viewer shows "Transmission sent". While it waits, what is said needs no wake word. Saying "cancel", or pressing Escape, drops it, and so does saying nothing for 5 minutes, long enough to type a careful message.
- **`talk`:** send what was `said`, usually `{1}` from a command or a recording, to someone in the mission's `talks`, named by `to`. Their reply comes back as a message, after a pause. Once it is answered, if the stage is still the same, its `agreed`, `refused` or `answered` actions run, as described below.
- **`sound`:** play one of the sounds in `src/sounds.ts`, in turn with what is said.
- **`play`:** play an audio clip by its file name, from `missions/`.
- **`set` and `add`:** change the mission's values.
- **`choose`:** set a value to one picked at random from a list.
- **`discover`:** add a hidden system or wormhole to the star chart, by its name.
- **`contact`:** the sensors find something the chart doesn't show, such as an energy signature, with its `name`, other names it goes by as `aliases`, and the `system` it is in. It lies `at` a planet, station or wormhole of that system, which can be a hidden one, such as a wormhole yet to open. It shows on the main viewer, and the ship can approach it, as described under [The ship](#the-ship). Watch `range` to act as the ship closes in.
- **`lose`:** the sensors lose a contact, by its name. A mission's contacts are all lost when it ends.
- **`vessel`:** bring in a vessel from `starmap/vessels.json`, by its `name`, as described under [Vessels](#vessels). It is in the ship's system unless a `system` is given. It starts at a planet, station or wormhole there named `from`, or else ahead of the ship and a little to its left, so a planet the ship orbits doesn't hide it, about as far off as it covers in `arrives` seconds (30 by default). It can bring a `hail` of its own. The vessels are all gone when the mission ends.
- **`dismiss`:** a vessel goes to warp, by its name.
- **`phenomenon`:** bring in a phenomenon from `starmap/phenomena.json`, by its `name`, as described under [Phenomena](#phenomena). It is in the ship's system unless a `system` is given. It starts at a planet, station or wormhole there named `from`, or else ahead of the ship, far enough off that its edge reaches the ship in about `arrives` seconds (30 by default). The phenomena are all gone when the mission ends.
- **`routine`:** run one of the mission's routines.
- **`stage`:** move to another stage. Anything still due from the stage before is dropped.
- **`after`:** do something in so many seconds.
- **`if`:** do `then` or `else` depending on a test.
- **`alert`:** set the alert condition.
- **`screen`:** show a scene on the main viewer over the ship's own view, until the mission ends or `null` clears it. It also resets the magnification.
- **`beacon`:** leave a warning beacon at the mouth of the wormhole named, in the system the ship is in, a little way out from it towards the ship. The viewer draws it there, flashing. It is saved in `cache/beacons.json` (`starmap.beacons`), so it stays after the mission ends, until a mission that hides the wormhole starts again.
- **`viewer`:** `true` switches to the viewscreen, as "on screen" does, and `false` goes back to the log.
- **`end`:** `won` completes the mission, and `failed` ends it as failed. A mission is also lost when the ship is destroyed or captured.

A mission's `talks` are the people it can talk with, each by name. They reply only with stock lines from the mission file, so every reply is voiced ahead of time with the mission's other lines. Each has `from`, who replies, and optionally a `voice`.

A message must include one of their `courtesies`, words or phrases such as "please" or "thank you", checked in the words as they were said. Otherwise, the example phrase nearest what was said decides how it's taken, by embedding with `search.model`. The phrases are:
- **`apologies`:** apologising.
- **`offences`:** offending them, in phrase lists by kind, such as threats or talk of trade.
- **Each request's `met`:** meeting that request.
- **`neutral`:** none of these. They stop anything else being forced to the nearest category.

How they reply:
- **An offence, or a message without a courtesy:** their outrage goes up one. They reply with that kind's line for the new outrage level, from its `replies`, or from `discourteous` when there was no courtesy, so each offence gets an angrier line. At `patience` offences, they refuse and the talks end.
- **While they're offended:** only an apology works. They reply with `forgiven`, then repeat their current request. Anything else gets the `waiting` line for their outrage.
- **When they're calm:** meeting the current request gets its `thanks`, then the next request's `ask`. The `requests` are made in order. Anything else, including a later request answered early, gets `unanswered`, then the current request again.
- **When every request is met:** they agree.

Each reply comes after a pause, a random number of seconds within `delays`: `calm` while they're calm, and `angry` while they're offended. Thorlian anger comes back fast. The `talk` action runs `agreed` or `refused` once that reply is answered, and otherwise `answered`.

No language model writes the replies. granite4:350m couldn't judge what was said, getting about half right where the nearest phrase got 19 of 20. It also didn't keep to the tone it was given.

`missions/ion-storm.json` is a short example. Once the ship reaches Kaelon, an ion storm drifts in from ahead. Raise the shields before it arrives and keep them up until it has passed, and the hull comes through untouched. With them down, the storm strikes the hull every few seconds while the ship is inside. The mission is complete once the storm has passed.

### Main viewer

The Viewscreen button fills the main panel with the main viewer. It always shows what is ahead of the ship, wherever navigation has put it, and a mission's scene over that while one is under way. "On screen" switches to it, and "off screen" goes back to the log. "Magnify" doubles the magnification, "magnify factor four" sets it, "zoom out" halves it and "normal view" resets it, up to `ship.maxMagnify`. Magnifying brings the subject to the middle of the view: what the scene adds, or else a vessel in view, or else a phenomenon in view, or else where the ship is going. A mission can have its own commands for these, and those come first.

The view is drawn in code. Systems, planets, stations, wormholes, sensor contacts, vessels and phenomena all come from the star chart, the navigation system and the programs that move vessels and phenomena, so a mission never draws them. A vessel's weapon fire reaches out to the ship as a beam. The ship's phasers reach back as orange beams, and its torpedoes as glowing shots that flash as they strike. A scene only adds what the chart can't hold, in layers named with `+` between them and drawn in that order. A mission can set a starting scene with `screen` at the top level, and change it with the `screen` action:

| Layer | Shows |
| --- | --- |
| `beacon` | A flashing warning beacon |

For example, `"beacon"`. When the ship is hit, the viewer shakes. Venting through an open breach weakens the hull without shaking it. If the shields took the hit, there's a blue shimmer and the shield impact sound. If they didn't, there's a burst of fire, an explosion and the damage alarm. Going to warp and dropping out of it have their own sounds too.

`missions/corvus.json` is a longer mission: orders from Admiral Picard to find a missing ship, an anomaly that opens into a wormhole as you move closer, which pulls the ship through to Grid 986 in the Delta Quadrant, with the Tamsin's warp trail found by scanning, an assimilated planet and a Borg attack, with hull breaches to seal, shield harmonics to rotate, the conduit straining the hull on the way back, repairs before reporting in, and a beacon to finish. The mission never moves the ship, and never takes over a navigation command. You fly it with the navigation system, and the mission moves on from where you go: into orbit of the planet, and into the conduit to escape. The conduit's own forces strike the ship both ways, as its `damage` in the star map says, so raise the shields before it draws you in. Full shields ride it out, but after the Borg attack the ship may need power diverted to the structural integrity field to survive the trip back.

`missions/first-contact.json` is a negotiation. Admiral Picard's briefing tells you what the Thorlians are like and adds their uncharted system, Thorla, to the star chart. Once the ship is in orbit of Thorla III, First Speaker Anoth hails it, in the `thorlian` voice when `piper.voices` sets one up, such as `"thorlian": "models/en_GB-jarvis-high.onnx"` in `config.local.json`. Answer their hail, then say "send message", "reply" or "respond". Once the computer says "Recording. Go ahead.", say your message, always with a courtesy. You can also say it in one go, as "tell them …" or "send a message saying …". Their reply takes 10 to 16 seconds while they're calm, and 3 to 6 while they're offended. You can't send another message until you've heard it. They ask four things in turn:
- why you have come;
- what you want from them, as traders once cheated them;
- whether you will help their children, sick with the grey fever;
- whether the Federation will stay out of their space unless invited.

Threats, trade, haste, refusals and plain speech offend them. Apologise before anything else, and they repeat the question. Once all four are answered, they agree to receive a Federation delegation, and the mission is complete.

The mission fails, without anyone turning hostile, if they are offended three times, if sixteen messages pass without agreement, or if you leave orbit mid-talk.

The Borg cube is a vessel from `starmap/vessels.json`. The mission only brings it in, ahead of the ship and to its left, about 25 seconds out. It closes in from the distance, an unknown vessel on sensors at first, and hails once it is close. Nothing raises the shields for you as it comes: raise them yourself, or call yellow or red alert, which does. Thirty seconds after you answer, it attacks, warning first that it is locking on if the shields are down. Unanswered, it attacks 45 seconds after hailing.

- **Shields down:** it boards and the ship is captured.
- **Shields up:** it fires every 8 seconds, adapting to the shields until they fail and its fire reaches the hull. Rotate the harmonics to set it back.

Phasers and torpedoes hit it, but it adapts to them within a few shots. It follows the ship about the system, but not into the conduit.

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

`npm test` runs the unit tests in `test/` with Node's test runner. They check which command each phrase goes to, the replies of the commands that don't need the model, authorisation, the navigation flow, and how the interface takes the wake word off what is heard. They run against a scratch config and scratch ship, comms and memory files in a temporary folder, with the clock mocked, so they never touch the live ship or need Ollama. No outside service is reached: tests that need the embedding model, the language models or Wikipedia stand in for them.

`node scripts/eval-loop.ts [<chat model>] [<extraction model>]` runs whole conversations through the command pipeline with the real models, `llm.model` and `llm.extractModel` unless others are given. It checks which command each request went to, or whether the model took it, what was noted and said, and how long each reply took to start and finish. It works on a scratch copy of memory with fresh timers, ship, messages and discoveries, so nothing real changes. It needs Ollama, and the music checks need `music.root`.

## Voice

The voice is `models/en_US-fedcomp-medium.onnx`. To change it, point `piper.model` at a different Piper `.onnx` voice, with its `.onnx.json` file next to it.

If the voice says a name wrongly, add a respelling to `piper.pronounce` in `config.local.json`, such as `"pronounce": { "Worf": "Wharf" }`. It is merged with the project's own list in `config.json`. Each entry is matched whole and with the same capitals, and is replaced just before the text is spoken. A word joined to another by a hyphen or apostrophe is not matched, so `"X": "10"` changes "Rigel X" but not "X-ray". Try spellings by piping a sentence to `piper/piper.exe --model models/en_US-fedcomp-medium.onnx --output_file test.wav`.

The project's list includes Roman numerals from II to XX, so "Rigel IV" is said "Rigel four" rather than "Rigel Roman four", and "Rigel V" rather than "Rigel vee". I isn't listed, as it would also catch the I in "Can I", so places numbered one are named with a 1 on the star chart, such as Talos 1.

Sentences the computer says often, and what it will say on arriving at the end of a journey, are voiced ahead of time and kept in `cache/voice`, so they play without waiting for Piper. Arrival lines are voiced as the ship sets off, once any reply under way has been voiced, so they never hold one up.

To change how fast it speaks, set `length_scale` under `inference` in the voice's `.onnx.json`: higher is slower. It is currently 1.2; above 1.3 the voice starts to sound bad. The filter and echo added in the browser are set in `src/voice.ts`.

# Comms and missions

## Comms

Transmissions arrive as hails, from Starfleet Command and the characters in a mission. When one arrives, the computer says "Incoming transmission from Admiral Picard", and Incoming blinks in the top bar until it is answered. Say "on screen", "answer", "open a channel" or "put it through", or press Incoming. The main viewer comes up and shows the Starfleet emblem with who it is from while the message plays. Answering comes before a mission's own commands, so "open a channel" answers a hail rather than starting one. With nothing waiting, "hail them" or "open hailing frequencies" hails the nearest vessel, as described under [Vessels](starmap.md#vessels).

"Any messages" says how many are waiting and who from, "replay last message" puts the newest on screen again, and "clear messages" forgets them all. Messages are spoken in their sender's voice, through a comms channel filter, and logged with who sent them. They are kept in the browser, the last `comms.keep` (50).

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

The places a mission goes are in `starmap/systems.json`, so they can be found, plotted and travelled to like any other. Those it discovers are marked `undiscovered`, as described under [The star chart](starmap.md#the-star-chart). A mission lists them in `hidden`, so they are hidden again when it starts and can be found again each time it is played. What is there, such as a wormhole's energy signature and its pull, belongs on the chart. The mission only reacts to it, such as by watching for `pulled`.

Speech recognition often misspells made-up names, such as "kalon" or "klon" for Kaelon. A mission's `aliases` give the other spellings of each name as patterns over whole words. These are put right before commands are matched, so the patterns only need the real name.

A mission's fixed lines are voiced as it begins and kept in the browser's cache, so they play without waiting for Piper. Lines that include values are kept the first time they are said.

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
| A vessel's name, such as `Borg cube` | What it is doing: `approaching`, `hailing`, `answered` (a hostile vessel waiting to act on its answered hail), `holding`, `attacking`, `leaving` or `destroyed`. Once it is gone, it stays at how it ended until the mission ends |
| A phenomenon's name, such as `ion storm` | What it is doing: `approaching`, `engulfing` the ship, or `passed`. It is `passed` once the ship is clear of it, and stays so once it is gone, even if it missed the ship |

The mission's own `values` hold the rest of its state. A mission can read the ship's values but not change them. Damage comes from what it brings in, such as vessels and phenomena, and from places on the chart, such as a wormhole's conduit.

The actions are:

- **`say`:** speak.
- **`message`:** a hail, `from` someone, in a `voice` set up in `piper.voices`, or played as a `clip` from `public/missions/` when that file is there, which waits to be answered. Its `answered` actions run when it is, if the stage that sent it is still under way, so a mission can give you time after a message before acting on it.
- **`record`:** record a message `to` someone. The main viewer shows "Recording transmission" and who it is to, and the next thing said is the message: it runs `do` with the message as `{1}`, and the viewer shows "Transmission sent". While it waits, what is said needs no wake word. Saying "cancel", or pressing Escape, drops it, and so does saying nothing for 5 minutes, long enough to type a careful message.
- **`talk`:** send what was `said`, usually `{1}` from a command or a recording, to someone in the mission's `talks`, named by `to`. Their reply comes back as a message, after a pause. Once it is answered, if the stage is still the same, its `agreed`, `refused` or `answered` actions run, as described below.
- **`sound`:** play one of the sounds in `src/sounds.ts`, in turn with what is said.
- **`play`:** play an audio clip by its file name, from `public/missions/`.
- **`set` and `add`:** change the mission's values.
- **`choose`:** set a value to one picked at random from a list.
- **`discover`:** add a hidden system or wormhole to the star chart, by its name.
- **`contact`:** the sensors find something the chart doesn't show, such as an energy signature, with its `name`, other names it goes by as `aliases`, and the `system` it is in. It lies `at` a planet, station or wormhole of that system, which can be a hidden one, such as a wormhole yet to open. It shows on the main viewer, and the ship can approach it, as described under [The ship](ship.md). Watch `range` to act as the ship closes in.
- **`lose`:** the sensors lose a contact, by its name. A mission's contacts are all lost when it ends.
- **`vessel`:** bring in a vessel from `starmap/vessels.json`, by its `name`, as described under [Vessels](starmap.md#vessels). It is in the ship's system unless a `system` is given. It starts at a planet, station or wormhole there named `from`, or else ahead of the ship and a little to its left, so a planet the ship orbits doesn't hide it, about as far off as it covers in `arrives` seconds (30 by default). It can bring a `hail` of its own. The vessels are all gone when the mission ends.
- **`dismiss`:** a vessel goes to warp, by its name.
- **`phenomenon`:** bring in a phenomenon from `starmap/phenomena.json`, by its `name`, as described under [Phenomena](starmap.md#phenomena). It is in the ship's system unless a `system` is given. It starts at a planet, station or wormhole there named `from`, or else ahead of the ship, far enough off that its edge reaches the ship in about `arrives` seconds (30 by default). The phenomena are all gone when the mission ends.
- **`routine`:** run one of the mission's routines.
- **`stage`:** move to another stage. Anything still due from the stage before is dropped.
- **`after`:** do something in so many seconds.
- **`if`:** do `then` or `else` depending on a test.
- **`alert`:** set the alert condition.
- **`screen`:** show a scene on the main viewer over the ship's own view, until the mission ends or `null` clears it. It also resets the magnification.
- **`beacon`:** leave a warning beacon at the mouth of the wormhole named, in the system the ship is in, a little way out from it towards the ship. The viewer draws it there, flashing. It is kept in the browser, so it stays after the mission ends, until a mission that hides the wormhole starts again.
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

`missions/corvus.json` is a longer mission: orders from Admiral Picard to find a missing ship, an anomaly that opens into a wormhole as you move closer, which pulls the ship through to Grid 986 in the Delta Quadrant, with the Tamsin's warp trail found by scanning, an assimilated planet and a Borg attack, with hull breaches to seal, shield harmonics to rotate, the conduit straining the hull on the way back, repairs before reporting in, and a beacon to finish. The mission never moves the ship, and never takes over a navigation command. You fly it with the navigation system, and the mission moves on from where you go: into orbit of the planet, and into the conduit to escape. The conduit's own forces strike the ship both ways, as its `damage` in the star map says, so raise the shields before it draws you in. Full shields ride it out, but after the Borg attack the ship may need power diverted to the structural integrity field to survive the trip back.

`missions/first-contact.json` is a negotiation. Admiral Picard's briefing tells you what the Thorlians are like and adds their uncharted system, Thorla, to the star chart. Once the ship is in orbit of Thorla III, First Speaker Anoth hails it, in the `thorlian` voice from `piper.voices`. Answer their hail, then say "send message", "reply" or "respond". Once the computer says "Recording. Go ahead.", say your message, always with a courtesy, such as "please", "thank you", "with respect", "we humbly", "we are honoured", "with your consent" or an apology. You can also say it in one go, as "tell them …" or "send a message saying …". Their reply takes 10 to 16 seconds while they're calm, and 3 to 6 while they're offended. You can't send another message until you've heard it. They ask four things in turn:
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

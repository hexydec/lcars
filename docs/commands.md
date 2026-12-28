# Commands

## Weather and news

- **`weather`** reads current conditions and the forecast for today and tomorrow from [Open-Meteo](https://open-meteo.com/), which is free and needs no key. It also puts the readings up on the main viewer, over the ship's view, as a card each for now, today and tomorrow with an icon for the conditions. Each card comes up as its sentence is read, and any not read come up once the reply finishes. They stay until closed with the Close button or Escape, or until a transmission comes on screen. Set the home town in the Setup panel. Its name is looked up with Open-Meteo's geocoding once, as it is saved, and only its coordinates are sent after that.
- **`headlines`** reads the latest `news.count` headlines from one of the RSS feeds in `news.feeds`. Say the feed's name, such as "the technology news"; the first is the default. Add any RSS feed that lets other sites read it (CORS) under a short name, such as `"sport": "https://rss.nytimes.com/services/xml/rss/nyt/Sports.xml"`.

## Other commands

Each is carried out in the browser, without the language model. The names are those in `commands.json`, shown beside each reply.

| Ask about | Command | Source |
| --- | --- | --- |
| Sunrise, sunset, daylight, UV, the moon | `daylight` | Open-Meteo forecast; moon phase is calculated |
| Sea temperature, waves, tides | `sea` | Open-Meteo marine. Tide times are estimated from hourly sea level, so treat them as approximate |
| Sums and unit conversions | `calculate` | Built-in parser, no `eval`. Sums can be said in words, "twelve times seven", and converted with `<value> <unit> to <unit>` |
| People, places, things | `wikipedia` | Wikipedia search, then the opening sentences of the article (`wikipedia.sentences`) |
| The time, date and stardate | `time` | Your clock |
| Timers and reminders | `set_timer`, `list_timers`, `cancel_timer` | Kept in the browser |
| A diagnostic of the computer itself | `status_report` | Processor cores, memory, storage, uptime, the embedding and language models and the voices (online, loading, failed to load or not installed), memory files and timers. Needs authorisation |
| Alerts | `set_alert`, `stand_down` | |
| A personal log | `start_personal_log`, `end_log` | |
| Notes | `write_memory`, `search_memory` | `memory.notes`, and memory search |
| The ship itself: when it was built, how many decks it has, its maximum warp and its captain | `about_ship` | Your ship and crew settings |
| Who the computer is, "who are you" or "what is your name" | `identify` | The ship's name |
| Whether the ship could set off, "can we go to warp": which drives are working, and anything holding it | `helm_status` | [The ship](ship.md) |
| Moving, stopping, turning or pointing the ship | `set_course`, `all_stop`, `turn`, `orbit` and the rest | [The ship](ship.md) |
| A place on the star chart | `locate_place`, `about_place`, `distance` | The star chart, then the look-up |

"What time is it", "what is the date" and "what is the stardate" give all three. They are also sent with everything the chat model talks through, with the ship's navigation state: where it is and what it is doing, any course laid in, what is ahead and on the main viewer, the nearest planet, sensor contacts, what is in the system, the shields and the damage report. Stardates use the Kelvin timeline format: the year, then the day of the year, such as 2026.356.

## Timers, reminders and alerts

Timers and reminders are kept in the browser, so they go off only while the page is open. When one goes off, the computer plays an alert tone and speaks it. One that fell due while the page was closed is announced when it is next opened.

Red alert turns the interface red, flashes it and sounds the klaxon four times. Yellow alert turns it amber with a single tone. Both raise the shields if they are down, and the computer says only the condition, such as "Red alert." Standing down leaves them as they are. Say "stand down" or "cancel red alert" to return to normal. The pill at the top left of the screen sets the alert too: its green, yellow and red buttons each give the spoken order, standing down for green, and the current condition is lit, with the others dimmed. A mission's alerts and the warning entering a wormhole raise the shields the same way.

## Personal log

Say "Computer, begin personal log". After "Recording", everything you say is written word for word to `data/logs/personal/YYYY-MM-DD.md`, with the stardate and time. No wake word is needed and the model isn't involved. Say "Computer, end log" to finish.

## Crew locations

"Where is Nova?", "Where's the captain?", "Who is on the bridge?" and "Where is everyone?" are answered from the crew in the config, without the model. The ship's schematic opens on the deck of the first room named, with each room someone is in flashing and their names on it, until another panel is shown. Each crew member has a name, a rank, a bio, their quarters and a schedule. Each schedule entry puts them in a place from one time to another on the days ticked. The place is a room on the ship, their own quarters, or not on board. An entry that passes midnight belongs to the day it starts on. Entries are checked in order. Outside them all, a person is in their quarters, or not on board if they have none.

A person can be named by their full name, first or last name, rank, or rank and last name, such as "Commander Patel". When several people match, as "lieutenant" might, they are all given, and the longest name said wins. The decks, rooms and crew are also given to the model in the chat prompt, so it can answer "who is the captain" or "what is on deck 2".

## Ship designer and crew manager

The **Setup** panel has three pages:

- **General:** the ship's name and when it was built, the home town the weather is for, and the authorisation code.
- **Decks:** the ship designer. Add decks, numbered from deck 1 at the top. On each deck, add rooms: bridge, engineering, galley, astrometrics, holodeck, Ten Forward, cargo bay, quarters, bathroom or toilet, each small, medium or large. For quarters, tick who sleeps there. Every deck has a turbolift at its centre, so it isn't added as a room.
- **Crew:** each crew member's name, rank, bio and schedule.

Save keeps them in the browser, over `config.json`, and they take effect at once: the computer answers with the new ship and crew, and an open schematic redraws. The defaults in `config.json` are a sample ship, the USS Kestrel. The **Ship** button on the sidebar shows the schematic: a schematic of the ship with its decks in the saucer, and the plan of the deck you pick. The schematic is labelled: each deck with its rooms, and the parts of the ship your rooms don't go in, such as the warp core and computer core in the engineering hull. It follows the ship's condition. A knocked-out warp drive, impulse engines or sensors flash red where they are drawn: the warp coils and core, the impulse engines, and the deflector dish. A breached deck flashes red too, and its label says so. Under the schematic, a status board gives the hull integrity, plating and shields, and whether each system is online, offline or being repaired. Click a deck, or its label, to see its plan. The plan is an oval deck with the turbolift at the stern and a straight corridor across to the bow. The rooms line both sides of the corridor, clockwise from the turbolift (along the top, then back along the bottom), each taking a share of the floor by its size. A small room only goes halfway out, and its larger neighbour on the same side takes the space behind it.

## Self-destruct

"Computer, initiate self-destruct sequence, command authorisation", followed by the code, starts it. It always needs the authorisation code. Give the code in the same command ("..., command authorisation Picard four seven alpha"), or wait for "Authorisation required." and give it then. The red alert klaxon sounds, and the computer warns once that the sequence has begun. The interface then locks to a countdown of `selfDestruct.minutes` (5 by default). Every other command is refused until "Computer, cancel self-destruct", which needs the code again. If the countdown runs out, the ship is destroyed, as described under [The ship](ship.md).

## Authorisation

The commands listed in `auth.commands` (`status_report` by default) need your authorisation code. When you give one of those commands, the computer holds the request and the computer says "Authorisation required." Say or type the code within 20 seconds. The input box masks it, and it isn't shown in the log, saved in the history, logged or sent to the model. Then:

- **Correct code:** the held request carries on. The code authorises that one request only, so every protected command asks for it again.
- **Wrong code:** "Authorisation code rejected." You can try again.
- **`auth.attempts` wrong codes:** access is locked for `auth.lockoutMinutes`.
- **"Cancel":** drops the request.

Set the code in the Setup panel. Only its hashes are kept, in `auth.codeHashes`: the SHA-256 of the code in lower case, with spaces and punctuation removed and spoken numbers turned into digits. So "Picard Alpha 1" and "picard alpha one" both become `picardalpha1`.

Numbers can be said or recognised in any mix of words and digits, such as "2 hundred and 47". Speech recognition may drop or mishear words it doesn't know, such as surnames, so the code is also accepted without its first word.

This is for fun, not security. Anyone with access to the browser can read what it keeps.

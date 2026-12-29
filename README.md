<img src=".github/readme/logo.svg" alt="LCARS logo: an orange elbow with lilac, blue and peach bars on black" width="150" height="150" align="right" />

# Computer

An LCARS ship's computer that runs entirely in the browser. It listens for the wake word "computer", carries out commands, speaks with a Piper voice, and keeps long-term memory of what you tell it. There is no server of its own: the voices and models are downloaded once from Hugging Face and run on the visitor's own machine.

<a href="https://hexydec.com/projects/lcars/"><img src=".github/readme/video.jpg" alt="Watch the demo video: the ship in orbit of Earth, its setup, a journey to Vulcan, questions answered, and missions" width="1280" height="720" /></a>

<a href="https://hexydec.com/projects/lcars/"><img src=".github/readme/demo-button.png" alt="Try the demo" width="240" height="56" /></a>

## What it can do

- **Voice control:** say "Computer" and a command, or type commands into the command box.
- **Navigation:** lay in a course and engage, at impulse or warp, across a star chart of about 60 systems, and watch the journey on a main viewer drawn in code, with generated planets, stations and wormholes.
- **Ship's systems:** shields, phasers and torpedoes, hull breaches and repairs, with damage that stays until it is fixed.
- **Missions:** follow a missing ship through a wormhole and face the Borg, or negotiate first contact with an extremely polite species.
- **Questions:** answers from its memory banks, then Memory Alpha for the Star Trek universe and Wikipedia for the real world.
- **Memory:** remembers what you tell it, and finds it again by meaning.
- **Everyday things:** timers, reminders, alerts, a personal log, the time and stardate, the weather and news headlines.
- **Your own ship:** a ship designer and crew manager, so the computer knows your decks, rooms and crew, and where everyone is.
- **Conversation:** where the graphics card can run it, IBM's Granite 4.0 can be switched on to talk freely.
- **Self-destruct:** protected by an authorisation code.

## How it works

- **Listening:** the microphone goes through Silero's voice activity model, which cuts it into phrases, and Moonshine writes each one down.
- **Thinking:** a phrase tree carries out most commands. An embedding model, mxbai-embed-xsmall, recognises other ways of saying them, sorts questions and searches memory. Where the graphics card can run it, IBM's Granite 4.0 350M can be loaded to talk freely.
- **Speaking:** Piper voices, run with ONNX Runtime, shaped with a filter and short echo.

Each sentence of a reply is voiced as soon as it is ready, and plays while the next is still being voiced.

## Installing

You need [Node.js](https://nodejs.org/) 22.18 or later, and a recent desktop browser.

```
npm install
npm run dev
```

Open the Vite URL and press **Engage**. On the first visit it downloads the speech recognition, the embedding model and the voices, about 300 MB in all, and opens the setup panel so you can set up your ship and crew while they load. They are kept in the browser's cache, so later visits load at once.

Click the red microphone, beside the command box, to switch on voice commands, then say "Computer, what is the length of the ship?". The **Help** button shows what else to say.

To put it on a web server, `npm run build` writes the site to `dist/`. See [Running and hosting](docs/running.md) for the headers to serve it with, and [Testing](docs/testing.md) to run the tests.

## Documentation

- [Running and hosting](docs/running.md): the startup screen, giving and cancelling commands, hosting, settings, and what the browser keeps.
- [How commands are recognised](docs/recognition.md): the phrase tree, the examples, and how questions are looked up.
- [Memory](docs/memory.md): the memory banks, and searching them by meaning.
- [Commands](docs/commands.md): weather and news, timers and alerts, the personal log, crew locations, the ship designer and crew manager, self-destruct and authorisation.
- [The ship](docs/ship.md): navigation, damage and repairs, the displays and the main viewer.
- [The star chart, vessels and phenomena](docs/starmap.md): the systems and planets, the other ships, and what drifts through space.
- [Comms and missions](docs/missions.md): transmissions, how a mission is written, and the missions that come with it.
- [Voices and sounds](docs/voices.md): the computer's voice, the other voices, and the sound effects.
- [Testing](docs/testing.md): the unit tests.

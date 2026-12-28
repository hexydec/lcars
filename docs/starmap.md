# The star chart, vessels and phenomena

## The star chart

`starmap/systems.json` holds the chart: about 60 systems placed by hand, in light years from Sol, with east to the right and north up. The Klingon Empire is to the north-east, about 112 light years to Qo'noS. The Romulans are north, beyond the Neutral Zone. Bajor and the Cardassians are to the south-west. Systems named after real stars, such as 40 Eridani for Vulcan, are about their real distance from Earth. The rest are placed where the shows suggest.

Each system has a `name`, `aliases` (other names, and how speech recognition might hear them, such as "kronos"), `x` and `y`, the `power` it belongs to, its `star` colour, a `description`, its `planets` with their class, and any `stations`. Planets and stations can have `aliases` too, such as "marse" for Mars. A planet can be a `moon` of another, and `assimilated` by the Borg, which is how the viewer draws it. `main` names the planet ships orbit when none is named, which is otherwise the first class M planet. Station `kind` is `starbase`, `station` or `shipyard`, and `orbit` names the planet a station is in orbit of. `powers` gives each power's colour on the chart.

A system's `wormholes` are the mouths in it. Each names the system its other mouth is in with `to`, and how long the ship takes to pass through from it in `seconds`. Its `look` sets how the viewer draws it: `vortex`, the swirling mouth, which is the default, or `anomaly`, an energy distortion of turning wisps and sparks. Either is closed and unseen from afar, opens as the ship comes within two and a half units, and closes again once it is further off. Its `damage`, such as `{ "power": 25, "every": 3 }`, is the energy its forces strike the ship with and how often, in seconds, while it is drawn into that mouth and passes through from it, as any hit does. The Corvus conduit strikes the same both ways, which full shields ride out, but a ship already damaged coming back may need power diverted to the structural integrity field. The Bajoran wormhole is stable and has none. Both mouths share the wormhole's `name`, and each lists its own in its system, so a wormhole can take longer one way than the other, and have its own `aliases` at each end, such as "gamma quadrant" at Bajor.

Places a mission needs are on the chart too. Those it discovers are marked `undiscovered`, a whole system or one wormhole. They are hidden from the chart, courses and scans until the ship finds them, by coming out of a wormhole into the system or by a mission's `discover` action. A hidden wormhole's mouth is still there on the viewer, opening as the ship comes near like any other. Once found, they stay on the chart, kept in the browser.

The planet classes used are B (geothermal), D (planetoid or moon), H (desert), J (gas giant), K (adaptable), L (marginal), M (Earth-like), N (reducing), O (ocean), P (ice) and Y (demon). The viewer draws each one differently. The names and classes come from the shows and from [STAPI](https://stapi.co/), the Star Trek API built from Memory Alpha. Where those don't give a class, it is a best guess.

Names such as Qo'noS can be given a pronunciation in `piper.pronounce`, as `config.json` does for Qo'noS, Ty'Gokor, T'Khut, H'atoria and Bajor. A name is matched whole and with its capitals, so a form such as Bajoran needs its own entry.

## Vessels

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

A messenger closes in and hails. Once answered, it holds near the ship (`holding`) until the mission sends it away with `dismiss`, when it goes to warp.

## Phenomena

`starmap/phenomena.json` lists what can drift through space, such as an ion storm. A mission brings one in with its `phenomenon` action. It then drifts on its own: the mission doesn't move it or make it strike the ship. A phenomenon heads for where the ship was when it appeared, or the system's star if the ship is elsewhere. It drifts in a straight line, through and on past that point as far again, then it is gone. Moving the ship out of its path at impulse avoids it. While it is there, it is a sensor contact, so scans list it and "show the ion storm on screen" finds it. The main viewer draws it where it really is, as a cloud ahead that grows as it nears. Once the ship is inside, the view is surrounded by it. Magnifying centres on a phenomenon in view, after a vessel.

Each phenomenon has:

- **Names:** its `name`, its `aliases`, and a `description` for scans.
- **Look:** a `look` for the viewer (`storm`), and its `radius` in the system's units.
- **Speed:** its `speed`, as times the ship's full impulse.
- **`damage`:** the `power` of the hit it strikes the ship with while the ship is inside it, at once and then `every` so many seconds. The hit goes through the damage model like any other, so the shields take it while they hold.
- **`lines`:** what the computer says as it engulfs the ship (`engulfing`) and once the ship is clear of it (`passed`). Each has a plain default.

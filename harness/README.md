# CBI art harness

Where Sara's drawings land. Two ways in, same contract.

## Files she exports

| what | file name | size |
|---|---|---|
| far layer (wall, window, shelves) | `room_far.png` | 2100 x 600 |
| mid layer (floor, counter) | `room_mid.png` | 2100 x 600 |
| near layer (in front of the player) | `room_near.png` | 2100 x 600 |
| shadow layer (optional) | `room_shadow.png` | 2100 x 600 |
| idle | `sara_idle.png` | 240 x 260 |
| walk, 8 frames | `sara_walk.png` | 1920 x 260 |
| sit | `sara_sit.png` | 240 x 260 |
| eat / drink | `sara_eat.png` | 240 x 260 |

Any prefix works (`supermarket_far.png`, `house_mid.png`); the last word before the
extension decides which slot the file fills. The character is 180 tall inside a
240x260 box, feet on the same line in every frame.

**Draw every layer with the whole room visible underneath, then export that layer
alone.** Layers drawn on separate blank canvases will not line up when stacked.

## The walk sheet

Eight frames in one row, 240x260 each (1920x260), the character 180 tall and the
feet on the baseline (y=220) in every frame.

- **Frame 0 and frame 4 are the two contacts.** Legs apart, both feet on the
  ground, weight over the front foot. The engine drops the body a few pixels and
  kicks up dust on these two frames, so they have to be the real footfalls.
- **Frame 2 and frame 6 are the passing poses.** The free leg passes the planted
  one, body at its highest.
- **Arms swing opposite the legs.** Left arm forward when the right leg is
  forward. They are what makes a walk read as a walk.
- Frames 1, 3, 5, 7 are the in-betweens; keep them close to their neighbours.

Four frames still loads, but the walk reads thin: with four poses the engine can
only put a footfall on every other pose, so the feet have to cover twice the
ground between steps and they look hurried.

## index.html

Open it in a browser, drop the files in, see the room assembled at the real
2100x600 with the player between mid and near, walk cycle running. It reports
wrong sizes and wrong character heights per file, and exports:

- `*_preview.png` - the room with the player in it
- `*_sheet.png` - every animation packed into 240x260 cells, baselines normalised to y=220
- `*.json` - the manifest the engine reads (layers, frames, cell size, baseline)

No server, no upload; the files never leave the machine. `index.html?demo=1` loads
the example art in `demo/`.

## check.py

The same contract from the command line, for when a batch comes back:

    python3 check.py ~/Downloads/drawings --manifest out.json

Prints one line per file with the verdict, exits 1 if anything needs a redraw.

# CBI engine

Two pages, both reading the same manifest the drawing harness exports.

- `index.html` - engine layer one: one room, one player, walk and sit, camera follows.
- `fight/index.html` - combat layer one: two players, health, one attack, knives.

Neither page is wired to the game or to the server. The game she plays is a separate
build at the root of this site.

## Screen sizes this was checked at

Her rule: the screen size changes with every device, so every build has to fit the
one it lands on. Checked by looking at the pixels at each shape, not by trusting the
CSS. Last checked 26 Dec 2026, both pages.

| shape | viewport | what it must show |
|---|---|---|
| tablet, sideways (her shape) | 1024 x 519 | room fills the width, bars top and bottom clear of the fighters |
| tablet, full screen | 1382 x 700 | same, nothing cut off |
| tablet, upright | 700 x 1100 | the whole stage turns 90 degrees and fills the tall screen |
| phone, sideways | 844 x 390 | same as tablet sideways, buttons still a comfortable thumb size |
| phone, upright | 390 x 844 | stage turns 90 degrees, nothing cut off, nothing to scroll |
| desktop window | 1024 x 625 | reference shape used for the first builds |

Both pages scale the same way: one 1024x600 stage, scaled to fit, never cropped and
never scrolling. When the screen is taller than it is wide the stage rotates so a
landscape game fills a portrait screen instead of sitting in it as a strip.

## What is on the fight page

Two players on one device. Player one: A and D, or the left pads. Player two: the
arrow keys, or the right pads. Attack: F and K, or the two اضرب buttons. Knives are
bought inside the fight only, from the two shop buttons at the bottom.

Numbers come from the game's design notes: 260 HP, 60 second rounds, health drains
slowly, knives are bought inside fight mode, a landed hit flashes and shakes.

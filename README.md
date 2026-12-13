# Random Block Brush (Zufallspinsel)

A Minecraft Bedrock add-on that gives you a **brush that turns blocks into random blocks from your own list**. Great for natural-looking dirt paths, stone floors, gravel roads, forest floors and ruins.

Author: FBW81C
YouTube: FBW81C

![Logo Random Block Brush](RandomBlock_RP/pack_icon.png)

[![Release Version Badge](https://img.shields.io/github/v/release/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon)](https://github.com/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon/releases)
[![Downloads@latest](https://img.shields.io/github/downloads/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon/latest/total)](https://github.com/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon/releases/latest)
[![Total Downloads](https://img.shields.io/github/downloads/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon/total)](https://github.com/FBW81C/Minecraft-Bedrock-Random-Block-Brush-Addon/releases)


## Features

- **Random block painting**: right-click a block and it becomes a random block from the brush's list
- **Configurable block lists** in an in-game menu, with **weights** (`granite*3` appears three times as often)
- **Multiple brushes**: every brush stores its own list, so you can have one for dirt paths, one for stone, and so on
- **Presets**: Dirt Path, Stone Mix, Gravel Path, Forest Floor, Sand Path, Old Stone Bricks
- **Radius 0–4**: paint a single block or a round area in the plane of the clicked side
- **Surface only** option: in a radius, only blocks with air, grass or flowers above them are replaced
- **Undo** for the last 20 actions
- **Safe**: containers (chests, furnaces, ...), bedrock, command blocks and portals are never replaced
- Bilingual UI (English / German), chosen automatically from the game language

> The brush can be used in survival but **cannot be crafted** and **does not consume blocks**. Get it from the creative inventory or with `/give`.

## Default dirt path preset

| Block | ID |
|---|---|
| Dripstone Block | `dripstone_block` |
| Rooted Dirt | `dirt_with_roots` |
| Granite | `granite` |
| Packed Mud | `packed_mud` |
| Brown Concrete Powder | `brown_concrete_powder` |
| Coarse Dirt | `coarse_dirt` |

## Requirements

| Component | Version |
|---|---|
| Minecraft Bedrock | min engine 1.21.90 (developed for v26.70) |
| `@minecraft/server` | 2.0.0 |
| `@minecraft/server-ui` | 2.0.0 |

The behavior pack and the resource pack depend on each other, so both packs must be applied to the world.

## Installation

**Option A – .mcaddon**

1. Open `RandomBlockBrush_FBW81C_v1.1.0.mcaddon` (double-click). Minecraft imports both packs.
2. Enable the behavior pack **Random Block Brush by FBW81C** in the world settings. The resource pack is added automatically.

**Option B – development folders**

1. Copy `RandomBlock_BP` into `development_behavior_packs` and `RandomBlock_RP` into `development_resource_packs`.
2. Enable both packs in the world settings.

## Usage

### Item

| Item | ID | Where |
|---|---|---|
| Random Block Brush / Zufallspinsel | `rbt:random_brush` | Creative inventory → *Equipment* |

```
/give @s rbt:random_brush
```

### Controls

| Action | Result |
|---|---|
| Use (right-click) on a block | Turns the block (or area) into random blocks from the list |
| Sneak + use | Opens the menu |
| Use with a brush that is not set up yet | Opens the menu |

### Menu

- **Set up / Edit this brush**
  - *Name* (optional): shown as the item name. Without a name, the translated default name is used.
  - *Preset*: pick a preset, or *Custom list* to use the text field
  - *Blocks*: comma-separated block IDs, `minecraft:` can be left out, weights with `*number`
  - *Radius*: 0 = single block, up to 4
  - *Replace surface only*: only used when the radius is above 0
- **Create new brush**: same form, gives you an additional brush
- **Undo**: restores the blocks of your last action (up to 20 actions)
- **Help**

Example block list:

```
granite*3, coarse_dirt*2, packed_mud, dirt_with_roots
```

Unknown block IDs are ignored and listed in chat. Blocks from other add-ons work with their full ID, e.g. `myaddon:my_block`.

The item's lore shows the block list with percentages and the radius.

## Behavior notes

- Painting only replaces the clicked block; with a radius it works in a circle in the plane of the clicked side (top, bottom or wall).
- The clicked block itself is always replaced, even with *surface only* turned on.
- Air and liquids are never replaced.
- Holding the use button does not repeat the action; every click paints once.
- Block states (e.g. rotation) are reset to the default state of the new block.

## Project structure

```
RandomBlock_BP/
├── manifest.json
├── pack_icon.png
├── items/
│   └── random_brush.json        The brush item (max stack size 1)
├── scripts/
│   └── main.js                  Menus, random painting, radius, undo
└── texts/                       Pack name and description (EN / DE)

RandomBlock_RP/
├── manifest.json
├── pack_icon.png
├── textures/
│   ├── item_texture.json
│   └── items/random_brush.png   Item icon
└── texts/                       All UI texts (en_US.lang / de_DE.lang)

dist/                            Packaged .mcaddon
```

### Translations

All visible texts are translation keys (`rbt.*`) in `RandomBlock_RP/texts/*.lang`. The script sends them as raw text (`{ translate: ... }`), so every player sees the UI in their own game language. To add a language, copy `en_US.lang`, translate it and add the language code to `texts/languages.json`.

### Data storage

Every brush stores its settings in item dynamic properties:

| Property | Content |
|---|---|
| `rbt:blocks` | JSON list of `{ id, weight }` |
| `rbt:radius` | Number 0–4 |
| `rbt:surface` | Surface only (true/false) |
| `rbt:name` | Custom name |

The undo history is kept in memory only.

## Known limitations

- The undo history is lost when the world is reloaded or after `/reload`.
- The item lore is not translated (Minecraft only allows plain text there). It only shows block IDs, percentages and the radius.
- Brushes from version 1.0 keep their old name until they are edited and saved once.
- Anyone holding a brush can use it. There is no permission system.

## Possible future features

- Crafting recipe and survival mode that consumes blocks
- Random block states (e.g. rotated logs or stairs)
- Square brush shape and larger radii
- More languages

## License

See [LICENSE.md](LICENSE.md). Free to use and modify, non-commercial, credit FBW81C.

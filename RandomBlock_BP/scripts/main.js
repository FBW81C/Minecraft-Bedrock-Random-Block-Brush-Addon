// Random Block Brush / Zufallspinsel - ein Addon von FBW81C
//
// Rechtsklick auf einen Block      -> Block (bzw. Bereich) zufaellig umwandeln
// Schleichen + Rechtsklick          -> Menue (einrichten, neuer Pinsel, rueckgaengig)
//
// Jeder Pinsel speichert seine eigene Blockliste im Item (Dynamic Properties).
// Alle sichtbaren Texte sind Uebersetzungsschluessel (siehe RandomBlock_RP/texts/*.lang),
// damit das Spiel sie in der Sprache des Spielers anzeigt.

import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData, FormCancelationReason } from "@minecraft/server-ui";

const TOOL_ID = "rbt:random_brush";
const PROP_BLOCKS = "rbt:blocks"; // JSON: [{ id, weight }]
const PROP_RADIUS = "rbt:radius"; // 0..MAX_RADIUS
const PROP_SURFACE = "rbt:surface"; // nur Oberflaeche ersetzen
const PROP_NAME = "rbt:name";

const MAX_RADIUS = 4;
const MAX_ENTRIES = 16;
const MAX_UNDO = 20;

/** Vorlagen. Gewichtung mit *n (z.B. "stone*3" kommt dreimal so oft vor). */
const PRESETS = [
  {
    key: "rbt.preset.path",
    blocks: "dripstone_block, dirt_with_roots, granite, packed_mud, brown_concrete_powder, coarse_dirt",
  },
  { key: "rbt.preset.stone", blocks: "stone*3, andesite*3, cobblestone, tuff" },
  { key: "rbt.preset.gravel", blocks: "gravel*3, coarse_dirt*2, andesite, cobblestone" },
  { key: "rbt.preset.forest", blocks: "podzol*2, coarse_dirt*2, dirt_with_roots, moss_block, dirt" },
  { key: "rbt.preset.sand", blocks: "sand*3, sandstone, smooth_sandstone, gravel" },
  {
    key: "rbt.preset.bricks",
    blocks: "stone_bricks*3, mossy_stone_bricks*2, cracked_stone_bricks*2, cobblestone",
  },
];

/** Bloecke, die nie ersetzt werden. */
const PROTECTED = new Set([
  "minecraft:bedrock",
  "minecraft:barrier",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:structure_block",
  "minecraft:jigsaw",
  "minecraft:end_portal_frame",
  "minecraft:end_portal",
  "minecraft:portal",
  "minecraft:end_gateway",
  "minecraft:light_block",
]);

/** Bloecke ueber dem Boden, die "Oberflaeche" nicht verdecken (Gras, Blumen, Schnee ...). */
const PASSABLE = /(short_grass|tall_grass|fern|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|lily_of_the_valley|snow_layer|leaf_litter|bush|petals|sapling|mushroom|torch|deadbush|vine|carpet)$/;

// ---------------------------------------------------------------------------
// Uebersetzung
// ---------------------------------------------------------------------------

/** Uebersetzbarer Text. Argumente ersetzen nacheinander die %s im Sprachtext. */
function t(key, ...args) {
  if (args.length === 0) return { translate: key };
  return {
    translate: key,
    with: { rawtext: args.map((a) => (typeof a === "object" ? a : { text: String(a) })) },
  };
}

/** Setzt mehrere Teile (Text oder t(...)) zu einer Nachricht zusammen. */
function raw(...parts) {
  return { rawtext: parts.map((p) => (typeof p === "string" ? { text: p } : p)) };
}

/** Anzeigename eines Pinsels: eigener Name oder der uebersetzte Item-Name. */
function toolName(cfg) {
  return cfg?.name ? cfg.name : t("item.rbt:random_brush.name");
}

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------

function normalizeId(rawId) {
  const id = rawId.trim().toLowerCase();
  return id.includes(":") ? id : `minecraft:${id}`;
}

function shortId(id) {
  return id.startsWith("minecraft:") ? id.slice("minecraft:".length) : id;
}

function isValidBlock(id) {
  try {
    BlockPermutation.resolve(id);
    return true;
  } catch {
    return false;
  }
}

/**
 * "granite*2, coarse_dirt" -> { entries: [{id, weight}], invalid: [string] }
 * Gleiche Bloecke werden zusammengefasst (Gewichte addiert).
 */
function parseBlockList(text) {
  const map = new Map();
  const invalid = [];
  for (const token of text.split(/[,;\s]+/)) {
    if (!token) continue;
    const m = token.match(/^([^*]+?)(?:\*(\d+))?$/);
    if (!m) {
      invalid.push(token);
      continue;
    }
    const id = normalizeId(m[1]);
    const weight = Math.max(1, Math.min(100, parseInt(m[2] ?? "1", 10) || 1));
    if (!isValidBlock(id)) {
      invalid.push(token);
      continue;
    }
    map.set(id, (map.get(id) ?? 0) + weight);
  }
  const entries = [...map].slice(0, MAX_ENTRIES).map(([id, weight]) => ({ id, weight }));
  return { entries, invalid };
}

function entriesToText(entries) {
  return entries.map((e) => shortId(e.id) + (e.weight > 1 ? `*${e.weight}` : "")).join(", ");
}

function percent(entry, entries) {
  const total = entries.reduce((s, e) => s + e.weight, 0);
  return Math.round((entry.weight / total) * 100);
}

function pickWeighted(entries) {
  const total = entries.reduce((s, e) => s + e.weight, 0);
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e.weight;
    if (r < 0) return e;
  }
  return entries[entries.length - 1];
}

/** Liest die Konfiguration aus dem Item. null = noch nicht eingerichtet. */
function readConfig(item) {
  if (!item || item.typeId !== TOOL_ID) return null;
  const rawBlocks = item.getDynamicProperty(PROP_BLOCKS);
  if (typeof rawBlocks !== "string") return null;
  let entries;
  try {
    entries = JSON.parse(rawBlocks);
  } catch {
    return null;
  }
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const radius = item.getDynamicProperty(PROP_RADIUS);
  const surface = item.getDynamicProperty(PROP_SURFACE);
  const name = item.getDynamicProperty(PROP_NAME);
  return {
    entries,
    radius: typeof radius === "number" ? radius : 0,
    surface: typeof surface === "boolean" ? surface : true,
    name: typeof name === "string" ? name : "",
  };
}

/**
 * Schreibt die Konfiguration ins Item und aktualisiert Name + Beschreibung.
 * Die Beschreibung (Lore) kann nur festen Text enthalten, deshalb ist sie sprachneutral.
 */
function writeConfig(item, cfg) {
  item.setDynamicProperty(PROP_BLOCKS, JSON.stringify(cfg.entries));
  item.setDynamicProperty(PROP_RADIUS, cfg.radius);
  item.setDynamicProperty(PROP_SURFACE, cfg.surface);
  item.setDynamicProperty(PROP_NAME, cfg.name);

  // Ohne eigenen Namen zeigt das Spiel den uebersetzten Item-Namen an
  item.nameTag = cfg.name ? `§r§6${cfg.name}` : undefined;

  const lore = cfg.entries.map((e) => `§7- ${shortId(e.id)} §8(${percent(e, cfg.entries)}%)`);
  lore.push(`§7Radius: §f${cfg.radius}`);
  lore.push("§8FBW81C");
  item.setLore(lore);
}

function describeConfig(cfg) {
  if (!cfg) return t("rbt.menu.not_configured");
  const parts = ["§e", toolName(cfg), "\n\n"];
  for (const e of cfg.entries) parts.push(`§f${shortId(e.id)} §7- ${percent(e, cfg.entries)}%\n`);
  parts.push("\n", t("rbt.menu.radius", cfg.radius));
  if (cfg.radius > 0) parts.push("\n", t("rbt.menu.surface_only", t(cfg.surface ? "rbt.yes" : "rbt.no")));
  return raw(...parts);
}

function getInventory(player) {
  return player.getComponent("minecraft:inventory")?.container;
}

/** Zeigt ein Formular; wiederholt es, falls der Spieler gerade "beschaeftigt" ist (z.B. Chat offen). */
async function showForm(player, form) {
  for (let i = 0; i < 40; i++) {
    const res = await form.show(player);
    if (res.cancelationReason !== FormCancelationReason.UserBusy) return res;
    await system.waitTicks(5);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Malen + Rueckgaengig
// ---------------------------------------------------------------------------

/** playerId -> Array von Aktionen [{ dimId, changes: [{ pos, perm }] }] */
const undoHistory = new Map();

const FACE_DIR = {
  Up: { x: 0, y: 1, z: 0 },
  Down: { x: 0, y: -1, z: 0 },
  North: { x: 0, y: 0, z: -1 },
  South: { x: 0, y: 0, z: 1 },
  West: { x: -1, y: 0, z: 0 },
  East: { x: 1, y: 0, z: 0 },
};

/** Kreisfoermige Offsets in der Ebene der angeklickten Seite. */
function planeOffsets(face, r) {
  const out = [];
  const limit = r * r + r; // etwas runder als r*r
  for (let a = -r; a <= r; a++) {
    for (let b = -r; b <= r; b++) {
      if (a * a + b * b > limit) continue;
      if (face === "Up" || face === "Down") out.push({ x: a, y: 0, z: b });
      else if (face === "North" || face === "South") out.push({ x: a, y: b, z: 0 });
      else out.push({ x: 0, y: a, z: b });
    }
  }
  return out;
}

function canReplace(block) {
  if (!block || !block.isValid) return false;
  if (block.isAir || block.isLiquid) return false;
  if (PROTECTED.has(block.typeId)) return false;
  // keine Kisten, Oefen usw. (wuerden ihren Inhalt verlieren)
  if (block.getComponent("minecraft:inventory")) return false;
  return true;
}

function isExposed(dim, pos, face) {
  const d = FACE_DIR[face] ?? FACE_DIR.Up;
  try {
    const n = dim.getBlock({ x: pos.x + d.x, y: pos.y + d.y, z: pos.z + d.z });
    if (!n) return true;
    return n.isAir || n.isLiquid || PASSABLE.test(n.typeId);
  } catch {
    return true;
  }
}

function paint(player, dim, center, face, cfg) {
  const changes = [];
  for (const o of planeOffsets(face, cfg.radius)) {
    const pos = { x: center.x + o.x, y: center.y + o.y, z: center.z + o.z };
    let block;
    try {
      block = dim.getBlock(pos);
    } catch {
      continue; // ausserhalb der Welt / nicht geladen
    }
    if (!canReplace(block)) continue;
    const isCenter = o.x === 0 && o.y === 0 && o.z === 0;
    if (!isCenter && cfg.surface && !isExposed(dim, pos, face)) continue;

    const entry = pickWeighted(cfg.entries);
    try {
      const old = block.permutation;
      block.setPermutation(BlockPermutation.resolve(entry.id));
      changes.push({ pos, perm: old });
    } catch {
      // ungueltiger Block -> ueberspringen
    }
  }

  if (changes.length === 0) return;

  let hist = undoHistory.get(player.id);
  if (!hist) undoHistory.set(player.id, (hist = []));
  hist.push({ dimId: dim.id, changes });
  if (hist.length > MAX_UNDO) hist.shift();

  try {
    dim.playSound("dig.gravel", center, { volume: 0.6, pitch: 0.9 + Math.random() * 0.3 });
  } catch {
    // Sound ist optional
  }
}

function undoLast(player) {
  const hist = undoHistory.get(player.id);
  const last = hist?.pop();
  if (!last) {
    player.sendMessage(t("rbt.msg.nothing_undo"));
    return;
  }
  const dim = world.getDimension(last.dimId);
  let n = 0;
  for (const c of last.changes.reverse()) {
    try {
      dim.getBlock(c.pos)?.setPermutation(c.perm);
      n++;
    } catch {
      // Chunk evtl. nicht geladen
    }
  }
  player.sendMessage(t("rbt.msg.undone", n));
}

// ---------------------------------------------------------------------------
// Menues
// ---------------------------------------------------------------------------

const openMenus = new Set();

async function openMainMenu(player) {
  if (openMenus.has(player.id)) return;
  openMenus.add(player.id);
  try {
    const inv = getInventory(player);
    const slot = player.selectedSlotIndex;
    const held = inv?.getItem(slot);
    const cfg = readConfig(held);
    const undoCount = undoHistory.get(player.id)?.length ?? 0;

    const actions = [];
    const form = new ActionFormData().title(t("rbt.menu.title")).body(describeConfig(cfg));

    if (held?.typeId === TOOL_ID) {
      form.button(t(cfg ? "rbt.menu.edit" : "rbt.menu.setup"), "textures/items/book_writable");
      actions.push("edit");
    }
    form.button(t("rbt.menu.new"), "textures/items/wood_shovel");
    actions.push("new");
    form.button(t("rbt.menu.undo", undoCount), "textures/items/clock_item");
    actions.push("undo");
    form.button(t("rbt.menu.help"), "textures/items/book_normal");
    actions.push("help");

    const res = await showForm(player, form);
    if (!res || res.canceled || res.selection === undefined) return;

    switch (actions[res.selection]) {
      case "edit":
        await editTool(player, slot, cfg);
        break;
      case "new":
        await editTool(player, -1, undefined);
        break;
      case "undo":
        undoLast(player);
        break;
      case "help":
        await showHelp(player);
        break;
    }
  } finally {
    openMenus.delete(player.id);
  }
}

/**
 * Einrichtungsformular.
 * slot >= 0: den Pinsel in diesem Slot bearbeiten; slot = -1: neuen Pinsel geben.
 */
async function editTool(player, slot, cfg) {
  const presetNames = [t("rbt.edit.preset_custom"), ...PRESETS.map((p) => t(p.key))];
  const defaultText = cfg ? entriesToText(cfg.entries) : PRESETS[0].blocks;

  const form = new ModalFormData()
    .title(t(slot >= 0 ? "rbt.edit.title_setup" : "rbt.edit.title_new"))
    .textField(t("rbt.edit.name"), t("rbt.edit.name_placeholder"), { defaultValue: cfg?.name ?? "" })
    .dropdown(t("rbt.edit.preset"), presetNames, { defaultValueIndex: cfg ? 0 : 1 })
    .textField(t("rbt.edit.blocks"), "granite, coarse_dirt*2, ...", { defaultValue: defaultText })
    .slider(t("rbt.edit.radius"), 0, MAX_RADIUS, { valueStep: 1, defaultValue: cfg?.radius ?? 0 })
    .toggle(t("rbt.edit.surface"), { defaultValue: cfg?.surface ?? true })
    .submitButton(t("rbt.edit.save"));

  const res = await showForm(player, form);
  if (!res || res.canceled || !res.formValues) return;

  const [nameRaw, presetIdx, blockText, radius, surface] = res.formValues;
  const preset = presetIdx > 0 ? PRESETS[presetIdx - 1] : undefined;
  const { entries, invalid } = parseBlockList(preset ? preset.blocks : String(blockText ?? ""));

  if (entries.length === 0) {
    const body = [t("rbt.error.body")];
    if (invalid.length) body.push("\n\n", t("rbt.error.unknown", invalid.join(", ")));
    body.push("\n\n", t("rbt.error.example"));
    await showForm(
      player,
      new MessageFormData()
        .title(t("rbt.error.title"))
        .body(raw(...body))
        .button1(t("rbt.ok"))
        .button2(t("rbt.close"))
    );
    return;
  }

  const newCfg = {
    entries,
    radius: Math.round(Number(radius) || 0),
    surface: Boolean(surface),
    name: String(nameRaw ?? "").trim(),
  };

  const inv = getInventory(player);
  if (!inv) return;

  let target = slot >= 0 ? inv.getItem(slot) : undefined;
  if (target?.typeId === TOOL_ID) {
    writeConfig(target, newCfg);
    inv.setItem(slot, target);
    player.sendMessage(t("rbt.msg.saved", toolName(newCfg)));
  } else {
    target = new ItemStack(TOOL_ID, 1);
    writeConfig(target, newCfg);
    const rest = inv.addItem(target);
    if (rest) {
      player.dimension.spawnItem(rest, player.location);
      player.sendMessage(t("rbt.msg.inv_full", toolName(newCfg)));
    } else {
      player.sendMessage(t("rbt.msg.received", toolName(newCfg)));
    }
  }

  if (invalid.length) {
    player.sendMessage(t("rbt.msg.ignored", invalid.join(", ")));
  }
}

async function showHelp(player) {
  const sections = ["use", "menu", "weight", "multi", "undo"];
  const body = [];
  for (const s of sections) body.push(t(`rbt.help.${s}_h`), "§r\n", t(`rbt.help.${s}`), "\n\n");
  body.push(t("rbt.help.credits"));

  await showForm(
    player,
    new MessageFormData()
      .title(t("rbt.help.title"))
      .body(raw(...body))
      .button1(t("rbt.ok"))
      .button2(t("rbt.close"))
  );
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Merkt sich, wann ein Spieler zuletzt einen Block angeklickt hat (gegen doppeltes Ausloesen). */
const lastBlockInteract = new Map();

world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
  const item = ev.itemStack;
  if (!item || item.typeId !== TOOL_ID) return;

  // Normale Block-Interaktion (Tuer oeffnen, Block platzieren ...) verhindern
  ev.cancel = true;
  if (ev.isFirstEvent === false) return;

  const player = ev.player;
  lastBlockInteract.set(player.id, system.currentTick);

  const sneaking = player.isSneaking;
  const cfg = readConfig(item);
  const dim = ev.block.dimension;
  const loc = ev.block.location;
  const face = ev.blockFace;

  // Im before-Event darf die Welt nicht veraendert werden -> naechster Tick
  system.run(() => {
    if (sneaking || !cfg) {
      openMainMenu(player);
      if (!cfg && !sneaking) player.sendMessage(t("rbt.msg.setup_first"));
      return;
    }
    paint(player, dim, loc, face, cfg);
  });
});

world.afterEvents.itemUse.subscribe((ev) => {
  if (ev.itemStack?.typeId !== TOOL_ID) return;
  const player = ev.source;
  // Wurde gerade ein Block angeklickt, kuemmert sich das Block-Event darum
  const last = lastBlockInteract.get(player.id);
  if (last !== undefined && system.currentTick - last <= 2) return;

  // In die Luft: Menue bei Schleichen oder wenn noch nicht eingerichtet
  if (player.isSneaking || !readConfig(ev.itemStack)) {
    openMainMenu(player);
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  undoHistory.delete(ev.playerId);
  lastBlockInteract.delete(ev.playerId);
});

/**
 * Builds renderer/emojiset.json (emoji picker data) from emojibase-data (MIT, © Miles Johnson):
 *   npm pack emojibase-data@15 ; tar xzf emojibase-data-*.tgz ; node scripts/gen-emoji.js package/en
 * Keeps the groups people pick icons from (no flags, no skin-tone variants) and emoji up to Unicode 13.1 (shown by every current OS).
 */
const fs = require("fs"), path = require("path");
const dir = process.argv[2]; if (!dir || !fs.existsSync(path.join(dir, "data.json"))) { console.error("usage: node scripts/gen-emoji.js <emojibase-data>/en"); process.exit(1); }
const data = require(path.resolve(dir, "data.json")); const msg = require(path.resolve(dir, "messages.json"));
const KEEP = [0, 1, 3, 4, 5, 6, 7, 8]; const NAMES = { 0: "Smileys", 1: "People", 3: "Animals & nature", 4: "Food & drink", 5: "Travel & places", 6: "Activities", 7: "Objects", 8: "Symbols" };
const groups = KEEP.map((g) => ({ name: NAMES[g] || (msg.groups.find((x) => x.order === g) || {}).message, items: [] }));
for (const e of data.filter((x) => KEEP.includes(x.group) && parseFloat(x.version) <= 13.1).sort((a, b) => (a.order || 0) - (b.order || 0))) {
  const words = [...new Set([e.label, ...(e.tags || [])].join(" ").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))].join(" ");
  groups[KEEP.indexOf(e.group)].items.push([e.emoji, words]);
}
fs.writeFileSync(path.join(__dirname, "..", "renderer", "emojiset.json"), JSON.stringify(groups));
console.log(groups.map((g) => g.name + " " + g.items.length).join(", "), "→", fs.statSync(path.join(__dirname, "..", "renderer", "emojiset.json")).size, "bytes");

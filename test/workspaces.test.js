/** Workspace management: recent list, new workspace, save as (copy), names. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const W = require("../src/workspaces"); const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack.split("\n").slice(0, 3).join("\n       ")); process.exitCode = 1; } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ws-"));

t("safe folder names", () => { assert.strictEqual(W.safeFolderName('Ast: "Era"/1?'), "Ast Era 1"); assert.strictEqual(W.safeFolderName("  ..  "), "Workspace"); assert.strictEqual(W.safeFolderName("Welt. "), "Welt"); assert.strictEqual(W.safeFolderName("Ä Ö ü"), "Ä Ö ü"); });
t("create: new folder, named, unique", () => {
  const a = W.createWorkspace(tmp, "Alpha"); assert.ok(W.isWorkspace(a)); assert.strictEqual(W.nameOf(a), "Alpha"); assert.strictEqual(path.basename(a), "Alpha");
  const b = W.createWorkspace(tmp, "Alpha"); assert.strictEqual(path.basename(b), "Alpha 2"); assert.strictEqual(W.nameOf(b), "Alpha");
});
t("recent list: newest first, deduped, capped, removable", () => {
  let l = []; for (let i = 0; i < 15; i++) l = W.addRecent(l, path.join(tmp, "w" + i), "W" + i, i);
  assert.strictEqual(l.length, W.MAX_RECENT); assert.strictEqual(l[0].name, "W14");
  l = W.addRecent(l, path.join(tmp, "w10"), "W10 again", 99); assert.strictEqual(l[0].name, "W10 again"); assert.strictEqual(l.filter((r) => r.dir.endsWith("w10")).length, 1);
  assert.strictEqual(W.forgetRecent(l, path.join(tmp, "w10")).length, l.length - 1);
  assert.strictEqual(W.renameRecent(l, path.join(tmp, "w13"), "X").find((r) => r.dir.endsWith("w13")).name, "X");
  assert.deepStrictEqual(W.addRecent(null, path.join(tmp, "q"), "Q", 1).map((r) => r.name), ["Q"]);
});
t("describe: current, missing and live names", () => {
  const a = W.createWorkspace(tmp, "Describe me"); W.writeName(a, "Renamed in file");
  const d = W.describeRecent([{ dir: a, name: "old" }, { dir: path.join(tmp, "gone"), name: "Gone" }], a);
  assert.strictEqual(d[0].name, "Renamed in file"); assert.ok(d[0].current); assert.ok(!d[0].missing); assert.ok(d[1].missing); assert.strictEqual(d[1].name, "Gone");
});
t("save as copies pages, assets and backups; the original stays", () => {
  const src = W.createWorkspace(tmp, "Source"); const ws = new Workspace(src).init();
  const pg = { id: "p1", title: "Hello", kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; ws.savePage(pg);
  fs.writeFileSync(path.join(src, "assets", "a.txt"), "x"); fs.mkdirSync(path.join(src, "backups"), { recursive: true }); fs.writeFileSync(path.join(src, "backups", "b.json"), "{}");
  const parent = path.join(tmp, "elsewhere"); const r = W.copyWorkspace(src, parent, "Campaign B");
  assert.ok(W.isWorkspace(r.dir)); assert.strictEqual(W.nameOf(r.dir), "Campaign B"); assert.strictEqual(W.nameOf(src), "Source");
  assert.ok(fs.existsSync(path.join(r.dir, "pages", "p1.json"))); assert.ok(fs.existsSync(path.join(r.dir, "assets", "a.txt"))); assert.ok(fs.existsSync(path.join(r.dir, "backups", "b.json")));
  assert.strictEqual(new Workspace(r.dir).init().getPage("p1").title, "Hello"); assert.ok(r.files >= 4);
  const r2 = W.copyWorkspace(src, parent, "Campaign B"); assert.notStrictEqual(r2.dir, r.dir);
});
t("save as refuses to copy into itself or a non-workspace", () => {
  const src = W.createWorkspace(tmp, "Self"); assert.throws(() => W.copyWorkspace(src, path.join(src, "inner"), "x"), /outside/); assert.throws(() => W.copyWorkspace(src, src, "x"), /outside/);
  assert.throws(() => W.copyWorkspace(path.join(tmp, "nothing"), tmp, "x"), /not a workspace/);
});
console.log(n + " passed");

/**
 * Formulas for the text: "8 + RF + Etappenzahl - 4", "max(3; Etappen - 4)", "DriftDays ÷ 3, maximal 5".
 * A tiny safe parser + evaluator (no eval). Pure CommonJS, runs in the browser and in Node.
 *
 *   numbers      3  3.5  (a comma is NOT a decimal sign here – it separates arguments / clauses; the input boxes accept 2,5 though)
 *   operators    + - * / ÷ × ^ %(modulo)      comparison  < > <= >= = == != <>
 *   implicit ×   3 (x - 4)   2 RF   (x + 1)(x - 1)
 *   functions    max min clamp round floor ceil trunc abs sign sqrt pow log avg sum if   (arguments separated by ; or ,)
 *   clauses      "…, maximal 5" (cap)   "…, minimal 2" (floor)   "…, gerundet" (round)   "…, aufgerundet / abgerundet"
 *   variables    any other word; looked up without caring about upper / lower case
 *
 * compile(src, { vars: ["RF", …] }) → { ok, error, names, unknown, run(values) }
 * evaluate(src, values)             → { ok, value, error }
 * suggest(text, caret, varNames)    → { from, to, items: [{ label, insert, kind, hint }] }   (autocomplete for the editor)
 */

const FUNCS = {
  max: { min: 1, max: 99, hint: "max(a; b; …) – the biggest", fn: (a) => Math.max(...a) },
  min: { min: 1, max: 99, hint: "min(a; b; …) – the smallest", fn: (a) => Math.min(...a) },
  clamp: { min: 3, max: 3, hint: "clamp(x; lowest; highest) – keep x between two limits", fn: (a) => Math.min(Math.max(a[0], a[1]), a[2]) },
  round: { min: 1, max: 2, hint: "round(x; digits) – round to the nearest (digits optional)", fn: (a) => { const f = 10 ** Math.trunc(a[1] || 0); return Math.round(a[0] * f) / f; } },
  floor: { min: 1, max: 1, hint: "floor(x) – round down", fn: (a) => Math.floor(a[0]) },
  ceil: { min: 1, max: 1, hint: "ceil(x) – round up", fn: (a) => Math.ceil(a[0]) },
  trunc: { min: 1, max: 1, hint: "trunc(x) – drop the decimals", fn: (a) => Math.trunc(a[0]) },
  abs: { min: 1, max: 1, hint: "abs(x) – without the minus sign", fn: (a) => Math.abs(a[0]) },
  sign: { min: 1, max: 1, hint: "sign(x) – -1, 0 or 1", fn: (a) => Math.sign(a[0]) },
  sqrt: { min: 1, max: 1, hint: "sqrt(x) – square root", fn: (a) => Math.sqrt(a[0]) },
  pow: { min: 2, max: 2, hint: "pow(x; y) – x to the power of y (also x ^ y)", fn: (a) => Math.pow(a[0], a[1]) },
  log: { min: 1, max: 2, hint: "log(x; base) – logarithm (base 10 when left out)", fn: (a) => (a.length > 1 ? Math.log(a[0]) / Math.log(a[1]) : Math.log10(a[0])) },
  avg: { min: 1, max: 99, hint: "avg(a; b; …) – the average", fn: (a) => a.reduce((s, x) => s + x, 0) / a.length },
  sum: { min: 1, max: 99, hint: "sum(a; b; …) – the total", fn: (a) => a.reduce((s, x) => s + x, 0) },
  if: { min: 3, max: 3, hint: "if(condition; then; else) – e.g. if(Etappen > 3; 2; 1)", lazy: true },
};
/** other spellings that mean the same function (German) */
const ALIASES = { runden: "round", aufrunden: "ceil", abrunden: "floor", betrag: "abs", wurzel: "sqrt", mittelwert: "avg", summe: "sum", wenn: "if", maximum: "max", minimum: "min", begrenzen: "clamp" };
/** words after a comma that change the result: "…, maximal 5" */
const CLAUSES = {
  maximal: { op: "cap", arg: true, hint: "maximal 5 – the result is at most 5" }, höchstens: { op: "cap", arg: true }, cap: { op: "cap", arg: true }, max: { op: "cap", arg: true },
  minimal: { op: "least", arg: true, hint: "minimal 2 – the result is at least 2" }, mindestens: { op: "least", arg: true }, min: { op: "least", arg: true },
  gerundet: { op: "round", arg: false, hint: "gerundet – round the result" }, round: { op: "round", arg: false },
  aufgerundet: { op: "ceil", arg: false, hint: "aufgerundet – round the result up" }, ceil: { op: "ceil", arg: false },
  abgerundet: { op: "floor", arg: false, hint: "abgerundet – round the result down" }, floor: { op: "floor", arg: false },
};
/** clause words that may follow without a comma ("DriftDays ÷ 3 maximal 5") – the long ones that cannot be a variable by accident */
const LONG_CLAUSES = new Set(["maximal", "minimal", "höchstens", "mindestens", "gerundet", "aufgerundet", "abgerundet"]);

const ID_START = /[\p{L}_]/u, ID_PART = /[\p{L}\p{N}_]/u;
const fold = (s) => String(s).toLowerCase();
const funcName = (n) => { const k = fold(n); return FUNCS[k] ? k : ALIASES[k] || null; };
/** Is `name` usable as a variable name? Returns an error text, or "". */
function badVarName(name) {
  const n = String(name || "").trim(); if (!n) return "A variable needs a name";
  if (!ID_START.test(n[0]) || [...n].some((c) => !ID_PART.test(c))) return "Variable names use letters, digits and _ only (no spaces)";
  if (funcName(n)) return `“${n}” is a function name`;
  if (LONG_CLAUSES.has(fold(n))) return `“${n}” is a reserved word`;
  return "";
}

class FormulaError extends Error { constructor(msg, pos = 0) { super(msg); this.pos = pos; } }

function tokenize(src) {
  const s = String(src == null ? "" : src).replace(/[−–]/g, "-").replace(/÷/g, "/").replace(/[×·∙]/g, "*");
  const out = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/\d/.test(c) || (c === "." && /\d/.test(s[i + 1] || ""))) { let j = i; while (j < s.length && /\d/.test(s[j])) j++; if (s[j] === ".") { j++; while (j < s.length && /\d/.test(s[j])) j++; } out.push({ t: "num", v: parseFloat(s.slice(i, j)), pos: i }); i = j; continue; }
    if (ID_START.test(c)) { let j = i + 1; while (j < s.length && ID_PART.test(s[j])) j++; out.push({ t: "id", v: s.slice(i, j), pos: i }); i = j; continue; }
    const two = s.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "<>"].includes(two)) { out.push({ t: "op", v: two === "<>" ? "!=" : two, pos: i }); i += 2; continue; }
    if ("+-*/^%<>=".includes(c)) { out.push({ t: "op", v: c === "=" ? "==" : c, pos: i }); i++; continue; }
    if (c === "(") { out.push({ t: "(", pos: i }); i++; continue; }
    if (c === ")") { out.push({ t: ")", pos: i }); i++; continue; }
    if (c === "," || c === ";") { out.push({ t: ",", pos: i }); i++; continue; }
    throw new FormulaError(`Unexpected “${c}”`, i);
  }
  out.push({ t: "end", pos: s.length });
  return out;
}

/** Parse into a tree. `known` = Set of lower-case variable names (null = accept any name; unknown ones are reported later). */
function parse(src) {
  const tk = tokenize(src); let p = 0; const names = new Map(); // lower → first spelling
  const peek = () => tk[p], next = () => tk[p++];
  const startsPrimary = (t) => t.t === "num" || t.t === "(" || (t.t === "id" && !(LONG_CLAUSES.has(fold(t.v)) && !(tk[p + 1] && tk[p + 1].t === "(")));
  const expect = (type, what) => { const t = next(); if (t.t !== type) throw new FormulaError(`Expected ${what}`, t.pos); return t; };

  function expr() { return cmp(); }
  function cmp() {
    let a = add();
    while (peek().t === "op" && ["<", ">", "<=", ">=", "==", "!="].includes(peek().v)) { const o = next().v; a = { k: "cmp", op: o, a, b: add() }; }
    return a;
  }
  function add() {
    let a = mul();
    while (peek().t === "op" && (peek().v === "+" || peek().v === "-")) { const o = next().v; a = { k: "bin", op: o, a, b: mul() }; }
    return a;
  }
  function mul() {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t.t === "op" && (t.v === "*" || t.v === "/" || t.v === "%")) { next(); a = { k: "bin", op: t.v, a, b: unary() }; }
      else if (startsPrimary(t)) a = { k: "bin", op: "*", a, b: unary(), implicit: true }; // 3 (x - 4), 2 RF
      else return a;
    }
  }
  function unary() {
    const t = peek();
    if (t.t === "op" && (t.v === "-" || t.v === "+")) { next(); const v = unary(); return t.v === "-" ? { k: "neg", a: v } : v; }
    return power();
  }
  function power() {
    const a = primary();
    if (peek().t === "op" && peek().v === "^") { next(); return { k: "bin", op: "^", a, b: unary() }; } // right-associative: 2 ^ 3 ^ 2
    return a;
  }
  function primary() {
    const t = next();
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "(") { const e = expr(); expect(")", "a closing )"); return e; }
    if (t.t === "id") {
      const fn = funcName(t.v);
      if (fn && peek().t === "(") {
        next(); const args = [];
        if (peek().t !== ")") { for (;;) { args.push(expr()); if (peek().t === ",") { next(); continue; } break; } }
        expect(")", `a closing ) for ${fn}(`);
        const f = FUNCS[fn]; if (args.length < f.min || args.length > f.max) throw new FormulaError(`${fn}() takes ${f.min === f.max ? f.min : f.min + (f.max > 50 ? " or more" : " to " + f.max)} value${f.max === 1 ? "" : "s"}, not ${args.length}`, t.pos);
        return { k: "call", fn, args, pos: t.pos };
      }
      if (fn) throw new FormulaError(`${t.v} is a function – write ${t.v}( … )`, t.pos);
      const key = fold(t.v); if (!names.has(key)) names.set(key, t.v);
      return { k: "var", name: key, label: t.v, pos: t.pos };
    }
    if (t.t === "end") throw new FormulaError("The formula ends too early", t.pos);
    if (t.t === ")") throw new FormulaError("Unexpected )", t.pos);
    if (t.t === ",") throw new FormulaError("Unexpected separator", t.pos);
    throw new FormulaError(`Unexpected “${t.v}”`, t.pos);
  }
  function clauses(tree) {
    for (;;) {
      let t = peek(), comma = false;
      if (t.t === ",") { comma = true; t = tk[p + 1]; }
      if (!t || t.t !== "id") break;
      const w = fold(t.v), c = CLAUSES[w]; if (!c || (!comma && !LONG_CLAUSES.has(w))) break;
      if (tk[comma ? p + 2 : p + 1] && tk[comma ? p + 2 : p + 1].t === "(") break; // max( … ) after a comma is a function, not a clause
      p += comma ? 2 : 1;
      tree = { k: "clause", op: c.op, a: tree, b: c.arg ? add() : null };
    }
    return tree;
  }
  if (peek().t === "end") throw new FormulaError("Write a formula", 0);
  const tree = clauses(expr());
  if (peek().t !== "end") { const t = peek(); throw new FormulaError(t.t === ")" ? "There is a ) too many" : t.t === "," ? "Unexpected separator – use ; only between function arguments" : `Unexpected “${t.v === undefined ? t.t : t.v}”`, t.pos); }
  return { tree, names };
}

function evalTree(n, vars, depth = 0) {
  switch (n.k) {
    case "num": return n.v;
    case "var": { const v = vars[n.name]; return v == null || !Number.isFinite(v) ? 0 : v; }
    case "neg": return -evalTree(n.a, vars);
    case "bin": {
      const a = evalTree(n.a, vars), b = evalTree(n.b, vars);
      switch (n.op) {
        case "+": return a + b; case "-": return a - b; case "*": return a * b;
        case "/": if (b === 0) throw new FormulaError("Division by 0", 0); return a / b;
        case "%": if (b === 0) throw new FormulaError("Division by 0", 0); return a % b;
        case "^": return Math.pow(a, b);
        default: return NaN;
      }
    }
    case "cmp": { const a = evalTree(n.a, vars), b = evalTree(n.b, vars); return ({ "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b, "==": Math.abs(a - b) < 1e-9, "!=": Math.abs(a - b) >= 1e-9 }[n.op]) ? 1 : 0; }
    case "call": {
      if (n.fn === "if") return evalTree(n.args[0], vars) ? evalTree(n.args[1], vars) : evalTree(n.args[2], vars);
      const r = FUNCS[n.fn].fn(n.args.map((a) => evalTree(a, vars))); if (!Number.isFinite(r)) throw new FormulaError(`${n.fn}() has no result for these numbers`, n.pos); return r;
    }
    case "clause": { const a = evalTree(n.a, vars); if (n.op === "cap") return Math.min(a, evalTree(n.b, vars)); if (n.op === "least") return Math.max(a, evalTree(n.b, vars)); if (n.op === "round") return Math.round(a); if (n.op === "ceil") return Math.ceil(a); return Math.floor(a); }
    default: return NaN;
  }
}

/** Compile once, run with different numbers. `vars` = the variable names the formula may use. */
function compile(src, { vars = [] } = {}) {
  let parsed; try { parsed = parse(src); } catch (e) { if (e instanceof FormulaError) return { ok: false, error: { msg: e.message, pos: e.pos }, names: [], unknown: [], run: () => ({ ok: false, error: e.message }) }; throw e; }
  const have = new Set(vars.map(fold)); const names = [...parsed.names.entries()].map(([k, label]) => ({ key: k, label })); const unknown = names.filter((n) => !have.has(n.key));
  const run = (values = {}) => {
    if (unknown.length) return { ok: false, error: `Unknown: ${unknown.map((u) => u.label).join(", ")}` };
    const map = {}; for (const [k, v] of Object.entries(values || {})) map[fold(k)] = typeof v === "number" ? v : parseNum(v);
    try { const value = evalTree(parsed.tree, map); if (!Number.isFinite(value)) return { ok: false, error: "No result for these numbers" }; return { ok: true, value }; }
    catch (e) { if (e instanceof FormulaError) return { ok: false, error: e.message }; throw e; }
  };
  return { ok: true, error: null, names, unknown, run };
}
function evaluate(src, values = {}) { let parsed; try { parsed = parse(src); } catch (e) { if (e instanceof FormulaError) return { ok: false, error: e.message }; throw e; } return compile(src, { vars: [...parsed.names.values()] }).run(values); }

/** "2,5" / " 3 " / "" → number (empty or nonsense = null) */
function parseNum(v) { if (typeof v === "number") return Number.isFinite(v) ? v : null; const s = String(v == null ? "" : v).trim().replace(/\s/g, "").replace(",", "."); if (s === "" || s === "-" || s === ".") return null; const n = Number(s); return Number.isFinite(n) ? n : null; }
/** Shown result: at most 2 decimals, no thousands separator, decimal sign of the locale ("12,5" for German). */
function formatNumber(v, locale) { if (!Number.isFinite(v)) return "–"; const r = Math.round(v * 100) / 100; try { return r.toLocaleString(locale || undefined, { maximumFractionDigits: 2, useGrouping: false }); } catch (e) { return String(r); } }

/** Autocomplete: what could the word at the caret become? `ctrl` = also offer everything when nothing is typed yet. */
function suggest(text, caret, varNames = [], { ctrl = false } = {}) {
  const s = String(text || ""); let to = Math.max(0, Math.min(caret == null ? s.length : caret, s.length)), from = to;
  while (from > 0 && ID_PART.test(s[from - 1])) from--;
  const prefix = s.slice(from, to); if (!prefix && !ctrl) return { from, to, items: [] };
  if (prefix && !ID_START.test(prefix[0])) return { from, to, items: [] };
  const q = fold(prefix); const items = [];
  const before = s.slice(0, from).trimEnd(); const afterComma = /[,;]$/.test(before);
  const starts = (n) => fold(n).startsWith(q);
  for (const v of varNames) if (v && starts(v) && fold(v) !== q) items.push({ label: v, insert: v, kind: "var", hint: "variable" });
  for (const [n, f] of Object.entries(FUNCS)) if (starts(n)) items.push({ label: n + "( )", insert: n + "(", kind: "fn", hint: f.hint });
  if (afterComma) for (const [n, c] of Object.entries(CLAUSES)) if (starts(n) && !["max", "min", "round", "ceil", "floor", "cap"].includes(n) && c.hint) items.push({ label: n, insert: n + (c.arg ? " " : ""), kind: "clause", hint: c.hint });
  if (!afterComma && q.length >= 2 && /[\p{L}\p{N}_)]$/u.test(before)) for (const n of ["maximal", "minimal", "gerundet"]) if (starts(n)) items.push({ label: ", " + n, insert: ", " + n + (CLAUSES[n].arg ? " " : ""), kind: "clause", hint: CLAUSES[n].hint });
  // an exact match of a function name is still offered (to get the bracket), but a lone exact variable is not
  const seen = new Set(); const list = items.filter((i) => { const k = i.kind + i.label; if (seen.has(k)) return false; seen.add(k); return true; });
  list.sort((a, b) => (a.kind === "var" ? 0 : 1) - (b.kind === "var" ? 0 : 1) || fold(a.label).localeCompare(fold(b.label)));
  return { from, to, items: list.slice(0, 8) };
}

/**
 * A preset as stored: { id, name, expr, vars: [{ name, def }], select: null | { label, options: [{ id, name, expr }] } }.
 * With a `select` the element shows a dropdown and every choice has its own formula (the variables are shared); `expr` is then not used.
 * Fixes whatever is wrong with a hand-edited / old one.
 */
function normalizePreset(raw) {
  const r = raw && typeof raw === "object" ? raw : {}; const seen = new Set(); const vars = [];
  for (const v of Array.isArray(r.vars) ? r.vars : []) { const name = String((v && v.name) || "").trim(); if (badVarName(name) || seen.has(fold(name))) continue; seen.add(fold(name)); const d = parseNum(v.def); vars.push({ name, def: d == null ? 0 : d }); }
  let select = null; const sel = r.select;
  if (sel && typeof sel === "object" && Array.isArray(sel.options) && sel.options.length) {
    const ids = new Set(); const options = [];
    for (const o of sel.options.slice(0, 24)) {
      let id = String((o && o.id) || "").replace(/[^\w-]/g, "").slice(0, 24); if (!id || ids.has(id)) { let k = options.length + 1; while (ids.has("o" + k)) k++; id = "o" + k; } ids.add(id);
      options.push({ id, name: String((o && o.name) || "").trim().slice(0, 60) || "Option " + (options.length + 1), expr: String((o && o.expr) || "").slice(0, 600) });
    }
    select = { label: String(sel.label || "").trim().slice(0, 40), options };
  }
  return { id: String(r.id || ""), name: String(r.name || "").trim().slice(0, 80) || "Formula", expr: String(r.expr || "").slice(0, 600), vars, select };
}
/** The choice an element has: its stored one when it still exists, else the first. null when the preset has no dropdown. */
function activeOption(preset, choice) { const p = preset && preset.select ? preset : normalizePreset(preset); return p.select ? p.select.options.find((o) => o.id === choice) || p.select.options[0] : null; }
/** The formula text that counts for a choice. */
function exprOf(preset, choice) { const o = activeOption(preset, choice); return o ? o.expr : (preset && preset.expr) || ""; }
/** Every formula text of a preset (one, or one per choice) – for checks. */
function allExprs(preset) { const p = normalizePreset(preset); return p.select ? p.select.options.map((o) => ({ id: o.id, name: o.name, expr: o.expr })) : [{ id: "", name: p.name, expr: p.expr }]; }
/** Result of a preset with the numbers (and the choice) an element holds; missing numbers use the preset's defaults. */
function runPreset(preset, values = {}, choice = "") {
  const p = normalizePreset(preset); const c = compile(exprOf(p, choice), { vars: p.vars.map((v) => v.name) }); if (!c.ok) return { ok: false, error: c.error.msg };
  const nums = {}; for (const v of p.vars) { const given = values ? parseNum(values[v.name] != null ? values[v.name] : values[fold(v.name)]) : null; nums[v.name] = given == null ? v.def : given; } return c.run(nums);
}

module.exports = { FUNCS, ALIASES, CLAUSES, tokenize, parse, compile, evaluate, suggest, parseNum, formatNumber, badVarName, normalizePreset, runPreset, activeOption, exprOf, allExprs, fold, FormulaError };

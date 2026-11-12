/**
 * Database views (gallery / table / list) for type pages and for databaseView blocks in the editor.
 * Options per view: group by (tag / type) + group order, sort (any column), property columns (show / hide),
 * row size, row colours from the tag (like Notion), filter box. Rendered into a plain DOM container.
 */
import { pageIconHtml, cx, api, esc, fold, TYPES } from "../cx.js";
import { locationChain, isPlace as isPlaceType } from "../../src/places.js";
import { popMenu } from "./menu.js";

export function rowsOf(attrs) {
  const filters = attrs.filters || [];
  const all = [...cx.pages.values()].filter((p) => p.kind !== "database");
  let rows = attrs.databaseId ? all.filter((p) => p.databaseId === attrs.databaseId) : all.filter((p) => p.kind === "row" || filters.some((f) => f.condition));
  for (const f of filters) {
    const c = fold(f.condition);
    if (!c) continue;
    if (f.property === "Type") rows = rows.filter((p) => fold(p.type) === c || fold(TYPES[p.type] ? TYPES[p.type].label : "") === c);
    else if (f.property === "Tags") rows = rows.filter((p) => (p.tags || []).some((t) => fold(t.label) === c));
  }
  return rows;
}

export function tagHtml(t) {
  const color = t.color || cx.tagColor(t.label) || "gray";
  return `<span class="cx-tag cx-tag-${color === "default" ? "gray" : color}">${esc(t.label)}</span>`;
}

const colorOf = (c) => (!c || c === "default" ? "gray" : c);
const tagColorOf = (p, label) => colorOf(((p.tags || []).find((t) => t.label === label) || {}).color || cx.tagColor(label));
const propOf = (p, name) => (p.props || []).find((x) => x.n === name);
const num = (s) => { const n = parseFloat(String(s).replace(",", ".")); return isNaN(n) ? null : n; };

function coverStyle(p) {
  if (!p.cover || !p.cover.src) return "";
  return `background-image:url('${cx.assetUrl(p.cover.src)}');background-position:center ${p.cover.posY != null ? p.cover.posY : 50}%`;
}

/** Property names found on the rows with how often they are filled, most common first. */
function propStats(rows) {
  const m = new Map();
  for (const p of rows) for (const x of p.props || []) { const e = m.get(x.n) || { name: x.n, count: 0, numeric: x.t === "number" }; e.count++; m.set(x.n, e); }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const DEFAULTS = { locSkip: true, collapsed: [], unfolded: [], groupSort: "az", sort: { key: "title", dir: 1 }, size: "m", colorRows: false, cols: null };

// ---------------------------------------------------------------- small dropdown panel
let openPanel = null;
function panel(anchor, html, wire) {
  if (openPanel) openPanel.close();
  const el = document.createElement("div"); el.className = "cx-dd"; el.innerHTML = html; document.body.appendChild(el);
  const r = anchor.getBoundingClientRect(); const w = el.offsetWidth;
  el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px"; el.style.top = Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 8) + "px";
  const close = () => { el.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", key, true); if (openPanel && openPanel.el === el) openPanel = null; };
  const away = (e) => { if (!el.contains(e.target)) close(); };
  const key = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => { document.addEventListener("mousedown", away, true); document.addEventListener("keydown", key, true); }, 0);
  openPanel = { el, close }; wire(el, close); return openPanel;
}

function card(p, o, cols, badge = "") {
  const t = TYPES[p.type] || TYPES.page; const hasCover = p.cover && p.cover.src;
  const tint = o.colorRows && o.__tint ? ` style="--rowc:var(--b-${o.__tint(p)})"` : "";
  const extra = cols.props.slice(0, 3).map((n) => { const x = propOf(p, n); return x ? `<div class="cx-card-prop"><span>${esc(n)}</span>${esc(x.v)}</div>` : ""; }).join("");
  return `<a class="cx-card${o.colorRows ? " is-tinted" : ""}" data-id="${p.id}" href="#"${tint}><div class="cx-card-cover${hasCover ? "" : " is-empty"}" style="${coverStyle(p)}">${hasCover ? "" : `<span class="cx-card-initial">${esc((p.title || "?").trim().charAt(0).toUpperCase())}</span>`}</div>${badge}<div class="cx-card-body"><div class="cx-card-title">${p.icon ? `<span class="cx-icon">${esc(p.icon)}</span>` : ""}${esc(p.title || "Untitled")}</div>${extra}<div class="cx-card-tags">${cols.type ? `<span class="cx-tag cx-tag-${t.color}">${esc(t.label)}</span>` : ""}${cols.tags ? (p.tags || []).filter((t) => !(o.skip && o.skip.has(t.label))).slice(0, 3).map(tagHtml).join("") : ""}</div></div></a>`;
}

/**
 * @param el container, @param attrs { view, groupBy, filters, databaseId, title, opts }, @param onChange({view, groupBy, opts})
 */
export function renderDatabase(el, attrs, onChange, { editable = true } = {}) {
  const st = { onNew: attrs.onNew, newLabel: attrs.newLabel, q: "", view: attrs.view || "gallery", groupBy: attrs.groupBy || null, filters: attrs.filters || [], databaseId: attrs.databaseId || "", title: attrs.title, o: { ...DEFAULTS, ...(attrs.opts || {}) } };
  const emit = () => onChange && onChange({ view: st.view, groupBy: st.groupBy, opts: { ...st.o } });
  // selecting pages to delete (type pages only): Select mode, Ctrl/Cmd-click, Shift-click; Delete key, right-click
  const canDelete = editable && !attrs.databaseId && !!cx.deletePages;
  const sel = new Set(); let selMode = false, anchor = null;
  const sortCmp = (stats) => (a, b) => {
    const { key, dir } = st.o.sort || DEFAULTS.sort; let r = 0;
    if (key === "title") r = String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base", numeric: true });
    else if (key === "edited") r = String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
    else if (key === "Type") r = ((TYPES[a.type] || {}).label || "").localeCompare((TYPES[b.type] || {}).label || "");
    else if (key === "Tags") r = String(((a.tags || [])[0] || {}).label || "").localeCompare(String(((b.tags || [])[0] || {}).label || ""));
    else { const x = propOf(a, key), y = propOf(b, key); if (!x && !y) r = 0; else if (!x) return 1; else if (!y) return -1; else { const nx = num(x.v), ny = num(y.v); r = nx !== null && ny !== null ? nx - ny : x.v.localeCompare(y.v, undefined, { numeric: true }); } }
    return r * dir || String(a.title || "").localeCompare(String(b.title || ""));
  };

  const draw = () => {
    const all = rowsOf(st);
    const stats = propStats(all); const names = stats.map((s) => s.name);
    const mixedTypes = new Set(all.map((p) => p.type)).size > 1;
    const colsCfg = st.o.cols || ["Tags", ...(mixedTypes ? ["Type"] : []), ...names.slice(0, 3)];
    const cols = { type: colsCfg.includes("Type"), tags: colsCfg.includes("Tags"), props: names.filter((n) => colsCfg.includes(n)) };
    const rows = all.filter((p) => !st.q || fold(p.title).includes(fold(st.q))).sort(sortCmp(stats));
    const size = st.o.size || "m";

    // ---- views of a list of pages (flat, or inside one group)
    const hideSkip = (o, t) => !(o && o.skip && o.skip.has(t.label)); // tags that only repeat a place name are left out inside the location tree
    const th = (key, label) => `<th data-sort="${esc(key)}" class="${(st.o.sort || {}).key === key ? "is-sorted" : ""}">${esc(label)}${(st.o.sort || {}).key === key ? ((st.o.sort.dir === 1) ? " ↑" : " ↓") : ""}</th>`;
    const theadHtml = `<thead><tr>${th("title", "Name")}${cols.type ? th("Type", "Type") : ""}${cols.tags ? th("Tags", "Tags") : ""}${cols.props.map((n) => th(n, n)).join("")}</tr></thead>`;
    const cellsOf = (p, o) => `${cols.type ? `<td><span class="cx-tag cx-tag-${(TYPES[p.type] || TYPES.page).color}">${esc((TYPES[p.type] || TYPES.page).label)}</span></td>` : ""}${cols.tags ? `<td><div class="cx-db-tags">${(p.tags || []).filter((t) => hideSkip(o, t)).map(tagHtml).join("")}</div></td>` : ""}${cols.props.map((n) => { const x = propOf(p, n); return `<td class="${x && x.t === "number" ? "is-num" : ""}">${x ? esc(x.v) : ""}</td>`; }).join("")}`;
    const trHtml = (p, o, nameHtml = null, extraStyle = "", cls = "") => `<tr data-id="${p.id}" class="${(st.o.colorRows ? "is-tinted " : "") + cls}" style="${st.o.colorRows ? `--rowc:var(--b-${o.__tint(p)});` : ""}${extraStyle}">${nameHtml || `<td class="cx-db-name">${p.icon ? esc(p.icon) + " " : ""}${esc(p.title || "Untitled")}</td>`}${cellsOf(p, o)}</tr>`;
    const liHtml = (p, o) => `<a class="cx-db-li${st.o.colorRows ? " is-tinted" : ""}" data-id="${p.id}" href="#"${st.o.colorRows ? ` style="--rowc:var(--b-${o.__tint(p)})"` : ""}><span class="cx-db-li-ico">${pageIconHtml(p)}</span><span class="cx-db-li-title">${esc(p.title || "Untitled")}</span><span class="cx-db-li-right">${cols.props.map((n) => { const x = propOf(p, n); return x ? `<span class="cx-db-pv" title="${esc(n)}">${esc(x.v)}</span>` : ""; }).join("")}${cols.type ? `<span class="cx-tag cx-tag-${(TYPES[p.type] || TYPES.page).color}">${esc((TYPES[p.type] || TYPES.page).label)}</span>` : ""}${cols.tags ? (p.tags || []).filter((t) => hideSkip(o, t)).slice(0, 4).map(tagHtml).join("") : ""}</span></a>`;
    const viewInner = (list, o, label) => {
      if (st.view === "table") return `<div class="cx-db-scroll"><table class="cx-db-table size-${size}">${theadHtml}<tbody>${list.map((p) => trHtml(p, o)).join("")}</tbody></table></div>`;
      if (st.view === "list") return `<div class="cx-db-list size-${size}">${list.map((p) => liHtml(p, o)).join("")}</div>`;
      return `<div class="cx-gallery size-${size}">${list.map((p) => card(p, o, cols)).join("")}${editable && !label ? `<a class="cx-card cx-card-new" data-new="1" href="#"><span>+ ${esc(st.newLabel || "New page")}</span></a>` : ""}</div>`;
    };
    const collapsedSet = new Set(st.o.collapsed || []), unfoldedSet = new Set(st.o.unfolded || []);
    const NONE = (l) => l === "No tag" || l === "No location";
    const typeForNew = ((st.filters.find((f) => f.property === "Type") || {}).condition || "page");
    const newType = Object.keys(TYPES).find((k) => k === fold(typeForNew) || fold(TYPES[k].label) === fold(typeForNew)) || "page";
    const caretBtn = (key, isC, attr = "data-gk") => `<span class="cx-caret" ${attr}="${esc(key)}" role="button" title="${isC ? "Unfold" : "Fold"}">${isC ? "▸" : "▾"}</span>`;

    // ---- plain groups (tag / type / property): every group can be folded, the state is remembered
    const groupBody = () => {
      const g = new Map();
      if (!st.groupBy) g.set("", rows);
      else for (const p of rows) {
        const keys = st.groupBy === "type" ? [(TYPES[p.type] || TYPES.page).label] : (st.groupBy || "").startsWith("prop:") ? ((propOf(p, st.groupBy.slice(5)) || {}).v ? propOf(p, st.groupBy.slice(5)).v.split(/,\s*/).filter(Boolean) : ["No tag"]) : p.tags && p.tags.length ? p.tags.map((t) => t.label) : ["No tag"];
        for (const k of keys) { if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
      }
      const groups = [...g.entries()];
      if (st.groupBy) groups.sort((a, b) => NONE(a[0]) - NONE(b[0]) || (st.o.groupSort === "size" ? b[1].length - a[1].length : st.o.groupSort === "za" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0])));
      st._foldable = groups.filter(([l]) => l).map(([l]) => "g:" + l);
      const groupTint = (label) => (st.groupBy === "type" ? (Object.values(TYPES).find((t) => t.label === label) || TYPES.page).color : colorOf(cx.tagColor(label)));
      return groups.map(([label, list]) => {
        const gc = label ? groupTint(label) : null;
        // a row is tinted by the tag it is grouped under, else by its first tag that has a colour (ignores generic tags like the type tag)
        const tintFor = (p) => (gc && label !== "No tag" ? (st.groupBy === "tag" ? tagColorOf(p, label) : gc) : colorOf((p.tags || [])[0] && ((p.tags[0].color) || cx.tagColor(p.tags[0].label))));
        const key = "g:" + label, isC = !!label && collapsedSet.has(key);
        const head = label ? `<div class="cx-db-group is-fold" data-gk="${esc(key)}">${caretBtn(key, isC)}<span class="cx-tag cx-tag-${label === "No tag" ? "gray" : tagColorOf(list[0], label)}">${esc(label === "No tag" && (st.groupBy || "").startsWith("prop:") ? "Not set" : label)}</span><span class="cx-db-count">${list.length}</span></div>` : "";
        return head + (isC ? "" : viewInner(list, { colorRows: st.o.colorRows, __tint: tintFor }, label));
      }).join("");
    };

    // ---- Location (nested): a tree built from the location hierarchy. Places become nodes, NPCs etc. hang below their location.
    const locationBody = () => {
      const skipSpace = st.o.locSkip !== false; const roots = [], nodes = new Map(), noloc = [];
      for (const p of rows) {
        const chain = locationChain(cx.pages, p, { skipSpace }); if (!chain.length) { noloc.push(p); continue; }
        let parent = null;
        for (const m of chain) { let n = nodes.get(m.id); if (!n) { n = { id: m.id, meta: m, page: null, rows: [], kids: [] }; nodes.set(m.id, n); (parent ? parent.kids : roots).push(n); } parent = n; }
        const leaf = nodes.get(chain[chain.length - 1].id); if (isPlaceType(p.type)) leaf.page = p; else leaf.rows.push(p);
      }
      const count = (n) => (n.count = (n.page ? 1 : 0) + n.rows.length + n.kids.reduce((a, k) => a + count(k), 0));
      roots.forEach(count);
      const byTitle = (a, b) => String(a.meta.title || "").localeCompare(String(b.meta.title || ""), undefined, { sensitivity: "base", numeric: true });
      const order = (list) => { list.sort(st.o.groupSort === "size" ? (a, b) => b.count - a.count || byTitle(a, b) : st.o.groupSort === "za" ? (a, b) => byTitle(b, a) : byTitle); list.forEach((n) => order(n.kids)); };
      order(roots);
      cx.ensureTagColors([...nodes.values()].map((n) => n.meta.title).filter(Boolean));
      const colOf = (n) => { const c = colorOf(cx.tagColor(n.meta.title)); return c === "gray" ? "blue" : c; };
      const hasSub = (n) => n.kids.length + n.rows.length > 0;
      st._foldable = [...nodes.values()].filter(hasSub).map((n) => "loc:" + n.id); st._locNodes = st._foldable;
      const oOf = (n, skip) => ({ colorRows: st.o.colorRows, __tint: () => colOf(n), skip });
      const sk = (n, skip) => new Set([...skip, n.meta.title]);
      const tools = `<div class="cx-loc-tools"><button type="button" class="cx-link" data-locall="expand">Expand all</button><span class="cx-dim">·</span><button type="button" class="cx-link" data-locall="collapse">Collapse all</button></div>`;

      let out = "";
      if (st.view === "list") {
        const node = (n, skip0) => {
          const key = "loc:" + n.id, isC = collapsedSet.has(key), col = colOf(n), skip = sk(n, skip0), o = oOf(n, skip), sub = hasSub(n);
          const caret = sub ? caretBtn(key, isC) : `<span class="cx-caret is-empty"></span>`;
          const line = n.page ? `<div class="cx-loc-line">${caret}${liHtml(n.page, o)}${sub ? `<span class="cx-db-count">${n.count - 1}</span>` : ""}</div>` : `<div class="cx-loc-line is-virtual">${caret}<a class="cx-loc-head cx-tag cx-tag-${col}" data-id="${n.id}" href="#">📍 ${esc(n.meta.title || "Untitled")}</a><span class="cx-db-count">${n.count}</span></div>`;
          const kids = isC ? "" : n.rows.map((p) => `<div class="cx-loc-line is-leaf"><span class="cx-caret is-empty"></span>${liHtml(p, o)}</div>`).join("") + n.kids.map((k) => node(k, skip)).join("");
          return `<div class="cx-loc-node" style="--lc:var(--b-${col})">${line}${kids ? `<div class="cx-loc-kids">${kids}</div>` : ""}</div>`;
        };
        out = `<div class="cx-db-list cx-loc-tree size-${size}">${roots.map((n) => node(n, new Set())).join("")}</div>`;
      } else if (st.view === "table") {
        const nCols = 1 + (cols.type ? 1 : 0) + (cols.tags ? 1 : 0) + cols.props.length;
        const trs = [];
        const node = (n, depth, skip0) => {
          const key = "loc:" + n.id, isC = collapsedSet.has(key), col = colOf(n), skip = sk(n, skip0), o = oOf(n, skip), sub = hasSub(n);
          const pad = `padding-left:${8 + depth * 20}px`; const caret = sub ? caretBtn(key, isC) : `<span class="cx-caret is-empty"></span>`;
          const bar = `box-shadow:inset 4px 0 0 var(--b-${col})`;
          if (n.page) trs.push(trHtml(n.page, o, `<td class="cx-db-name" style="${pad};${bar}">${caret}${n.page.icon ? esc(n.page.icon) + " " : ""}${esc(n.page.title || "Untitled")}${sub ? ` <span class="cx-db-count">${n.count - 1}</span>` : ""}</td>`));
          else trs.push(`<tr class="cx-loc-vrow"><td colspan="${nCols}" style="${pad};${bar}">${caret}<a class="cx-loc-head cx-tag cx-tag-${col}" data-id="${n.id}" href="#">📍 ${esc(n.meta.title || "Untitled")}</a> <span class="cx-db-count">${n.count}</span></td></tr>`);
          if (isC) return;
          for (const p of n.rows) trs.push(trHtml(p, o, `<td class="cx-db-name" style="padding-left:${8 + (depth + 1) * 20}px;${bar}"><span class="cx-caret is-empty"></span>${p.icon ? esc(p.icon) + " " : ""}${esc(p.title || "Untitled")}</td>`));
          for (const k of n.kids) node(k, depth + 1, skip);
        };
        roots.forEach((n) => node(n, 0, new Set()));
        out = `<div class="cx-db-scroll"><table class="cx-db-table cx-loc-table size-${size}">${theadHtml}<tbody>${trs.join("")}</tbody></table></div>`;
      } else {
        // gallery: the grid stays. A place that contains others is a stack – strips of its sub-places peek out below the card; clicking unfolds it into a panel, level by level
        const stripsOf = (n, o) => { const subs = [...n.kids.map((k) => k.page || { title: k.meta.title, cover: k.meta.cover }), ...n.rows]; const show = subs.slice(0, 3); return show.map((x, i) => `<i style="${coverStyle(x)};--si:${i}">${esc(x.title || "")}</i>`).join("") + (subs.length > 3 ? `<b>+${subs.length - 3}</b>` : ""); };
        const cell = (n, skip0) => {
          const key = "loc:" + n.id, open = unfoldedSet.has(key), col = colOf(n), skip = sk(n, skip0), o = oOf(n, skip), sub = hasSub(n);
          const inner = () => n.rows.map((p) => card(p, o, cols)).join("") + n.kids.map((k) => cell(k, skip)).join("");
          if (!n.page) { // a place that is not on this page (another type): a section
            const isC = collapsedSet.has(key);
            return `<div class="cx-gsec" style="--lc:var(--b-${col})"><div class="cx-loc-line is-virtual">${caretBtn(key, isC)}<a class="cx-loc-head cx-tag cx-tag-${col}" data-id="${n.id}" href="#">📍 ${esc(n.meta.title || "Untitled")}</a><span class="cx-db-count">${n.count}</span></div>${isC ? "" : `<div class="cx-gallery size-${size}">${inner()}</div>`}</div>`;
          }
          if (!sub) return card(n.page, o, cols);
          const badge = `<span class="cx-stack-badge" data-sk="${esc(key)}" role="button" title="${open ? "Fold" : "Unfold"} (${n.count - 1})">${open ? "▾" : "▸"} ${n.count - 1}</span>`;
          if (!open) return `<div class="cx-stack" style="--lc:var(--b-${col})">${card(n.page, o, cols, badge)}<div class="cx-stack-strips" data-sk="${esc(key)}" title="Unfold">${stripsOf(n, o)}</div></div>`;
          return `<div class="cx-unfold" style="--lc:var(--b-${col})"><div class="cx-gallery size-${size}">${card(n.page, o, cols, badge)}${inner()}</div></div>`;
        };
        out = `<div class="cx-gallery size-${size}">${roots.map((n) => cell(n, new Set())).join("")}</div>`;
      }
      if (noloc.length) { const key = "g:No location", isC = collapsedSet.has(key); st._foldable.push(key); out += `<div class="cx-db-group is-fold" data-gk="${key}">${caretBtn(key, isC)}<span class="cx-tag cx-tag-gray">No location</span><span class="cx-db-count">${noloc.length}</span></div>${isC ? "" : viewInner(noloc, { colorRows: st.o.colorRows, __tint: () => "gray" }, "No location")}`; }
      return tools + out;
    };
    const body = st.groupBy === "location" ? locationBody() : groupBody();

    const vb = (v, t) => `<button type="button" class="cx-chip${st.view === v ? " is-on" : ""}" data-view="${v}">${t}</button>`;
    const sk = (st.o.sort || {}).key;
    el.innerHTML = `<div class="cx-db-bar">${st.title ? `<span class="cx-db-title">${esc(st.title)}</span>` : ""}<span class="cx-db-spacer"></span>${vb("gallery", "Gallery")}${vb("table", "Table")}${vb("list", "List")}<span class="cx-db-sep"></span><button type="button" class="cx-chip${sk && sk !== "title" || (st.o.sort && st.o.sort.dir === -1) ? " is-on" : ""}" data-dd="sort">Sort</button><button type="button" class="cx-chip${st.groupBy ? " is-on" : ""}" data-dd="group">Group${st.groupBy ? ": " + (st.groupBy === "tag" ? "Tag" : st.groupBy === "type" ? "Type" : st.groupBy === "location" ? "Location" : st.groupBy.slice(5)) : ""}</button><button type="button" class="cx-chip${st.o.cols ? " is-on" : ""}" data-dd="props">Properties</button><button type="button" class="cx-chip${st.o.size !== "m" ? " is-on" : ""}" data-dd="size">Size</button><button type="button" class="cx-chip${st.o.colorRows ? " is-on" : ""}" data-color="1" title="Colour rows by tag">Colour</button>${canDelete ? `<button type="button" class="cx-chip${selMode ? " is-on" : ""}" data-selmode="1" title="Select pages to delete (or Ctrl-click)">Select</button>${selMode ? `<button type="button" class="cx-chip" data-selall="1">All</button>` : ""}<button type="button" class="cx-chip cx-chip-danger" data-seldel="1"${sel.size ? "" : " hidden"}>Delete ${sel.size}</button>` : ""}<input class="cx-db-search" placeholder="Filter…" value="${esc(st.q)}"/></div><div class="cx-db-body">${body || '<div class="cx-empty">No pages yet.</div>'}</div>`;

    // fold / unfold: groups, location nodes (list, table, section headers) and gallery stacks. Remembered with the view.
    const flip = (field, key, on) => { const cur = new Set(st.o[field] || []); if (on === undefined ? cur.has(key) : !on) cur.delete(key); else cur.add(key); st.o[field] = [...cur]; };
    el.querySelectorAll("[data-gk]").forEach((n) => n.addEventListener("click", (e) => { if (e.target.closest("a")) return; e.preventDefault(); e.stopPropagation(); flip("collapsed", n.dataset.gk); emit(); draw(); }));
    el.querySelectorAll("[data-sk]").forEach((n) => n.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); flip("unfolded", n.dataset.sk, !(st.o.unfolded || []).includes(n.dataset.sk)); emit(); draw(); }));
    el.querySelectorAll("[data-locall]").forEach((b) => b.addEventListener("click", () => {
      const all = st._locNodes || [];
      const gal = st.view === "gallery"; // in the gallery only the stacks fold; the section headers of places that are not on the page stay open
      if (b.dataset.locall === "expand") { st.o.collapsed = (st.o.collapsed || []).filter((k) => !k.startsWith("loc:")); st.o.unfolded = [...new Set([...(st.o.unfolded || []), ...all])]; }
      else { if (!gal) st.o.collapsed = [...new Set([...(st.o.collapsed || []), ...all])]; st.o.unfolded = []; }
      emit(); draw();
    }));
    el.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { st.view = b.dataset.view; emit(); draw(); }));
    el.querySelector("[data-color]").addEventListener("click", () => { st.o.colorRows = !st.o.colorRows; emit(); draw(); });
    el.querySelectorAll("th[data-sort]").forEach((h) => h.addEventListener("click", () => { const k = h.dataset.sort; const cur = st.o.sort || DEFAULTS.sort; st.o.sort = { key: k, dir: cur.key === k ? -cur.dir : 1 }; emit(); draw(); }));
    const search = el.querySelector(".cx-db-search");
    search.addEventListener("input", () => { st.q = search.value; const pos = search.selectionStart; draw(); const s2 = el.querySelector(".cx-db-search"); s2.focus(); s2.setSelectionRange(pos, pos); });
    // ---- open / select / delete
    const items = () => [...el.querySelectorAll("[data-id]")].filter((n) => !n.classList.contains("cx-loc-head"));
    const paint = () => {
      items().forEach((n) => n.classList.toggle("is-selected", sel.has(n.dataset.id)));
      const d = el.querySelector("[data-seldel]"); if (d) { d.hidden = !sel.size; d.textContent = "Delete " + sel.size; }
      const m = el.querySelector("[data-selmode]"); if (m) m.classList.toggle("is-on", selMode || sel.size > 0);
    };
    const doDelete = async (ids) => { if (!ids.length) return; await cx.deletePages(ids); sel.clear(); selMode = false; };
    el.querySelectorAll("[data-id]").forEach((n) => {
      const selectable = canDelete && !n.classList.contains("cx-loc-head"); const id = n.dataset.id;
      n.addEventListener("click", (e) => {
        e.preventDefault();
        if (selectable && (selMode || e.ctrlKey || e.metaKey)) { if (sel.has(id)) sel.delete(id); else sel.add(id); anchor = id; paint(); return; }
        if (selectable && e.shiftKey) { const ids = items().map((x) => x.dataset.id); const a = ids.indexOf(anchor && ids.includes(anchor) ? anchor : id), b = ids.indexOf(id); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((i) => sel.add(i)); paint(); return; }
        if (sel.size) { sel.clear(); paint(); }
        cx.openPage(id, { newTab: false });
      });
      n.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); cx.openPage(id, { newTab: true }); } });
      if (selectable) n.addEventListener("contextmenu", (e) => {
        e.preventDefault(); const many = sel.has(id) && sel.size > 1; const ids = many ? [...sel] : [id];
        popMenu(e.clientX, e.clientY, [{ head: many ? `${ids.length} pages selected` : (cx.pageTitle(id) || "Untitled") }, ...(many ? [] : [{ label: "Open", fn: () => cx.openPage(id) }, { label: "Open in new tab", fn: () => cx.openPage(id, { newTab: true }) }]), { label: many ? `Delete ${ids.length} pages…` : "Delete…", fn: () => doDelete(ids) }, ...(many ? [{ label: "Clear selection", fn: () => { sel.clear(); paint(); } }] : [{ label: "Select", fn: () => { sel.add(id); anchor = id; paint(); } }])]);
      });
    });
    const sm = el.querySelector("[data-selmode]"); if (sm) sm.onclick = () => { selMode = !selMode; if (!selMode) sel.clear(); draw(); };
    const sa = el.querySelector("[data-selall]"); if (sa) sa.onclick = () => { const all = items().map((x) => x.dataset.id); if (all.every((i) => sel.has(i))) sel.clear(); else all.forEach((i) => sel.add(i)); paint(); };
    const sd = el.querySelector("[data-seldel]"); if (sd) sd.onclick = () => doDelete([...sel]);
    paint();
    if (canDelete && !el.__selKeys) { // Delete / Esc while pages are selected (the listener goes away with the view)
      el.__selKeys = (e) => {
        if (!el.isConnected) { document.removeEventListener("keydown", el.__selKeys, true); el.__selKeys = null; return; }
        if (!sel.size) return; const a = document.activeElement; if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
        if (document.querySelector(".cx-modal-wrap,.cx-search-wrap")) return;
        if (e.key === "Escape") { sel.clear(); selMode = false; draw(); } else if (e.key === "Delete") { e.preventDefault(); doDelete([...sel]); }
      };
      document.addEventListener("keydown", el.__selKeys, true);
    }
    const nw = el.querySelector("[data-new]");
    if (nw) nw.addEventListener("click", async (e) => {
      e.preventDefault(); if (st.onNew) return st.onNew(); const id = crypto.randomUUID();
      const pg = { id, title: "", kind: "row", parentId: st.databaseId || null, databaseId: st.databaseId || null, type: newType, tags: [], props: [], relations: [], icon: null, cover: null, order: 0, doc: { type: "doc", content: [{ type: "paragraph" }] } };
      await api.createPage(pg); cx.upsertMeta({ ...pg, doc: undefined }); cx.openPage(id);
    });

    // ---- dropdowns
    const radio = (name, val, cur, label) => `<label class="cx-dd-row"><input type="radio" name="${name}" value="${esc(val)}"${String(cur) === String(val) ? " checked" : ""}/> ${label}</label>`;
    el.querySelectorAll("[data-dd]").forEach((btn) => btn.addEventListener("click", () => {
      const kind = btn.dataset.dd;
      if (kind === "sort") {
        const cur = st.o.sort || DEFAULTS.sort; const keys = [["title", "Name"], ["edited", "Last edited"], ...(mixedTypes ? [["Type", "Type"]] : []), ["Tags", "Tag"], ...names.map((n) => [n, n])];
        panel(btn, `<div class="cx-dd-title">Sort by</div>${keys.map(([k, l]) => radio("k", k, cur.key, esc(l))).join("")}<div class="cx-dd-sep"></div>${radio("d", 1, cur.dir, "Ascending (A → Z, small → large)")}${radio("d", -1, cur.dir, "Descending (Z → A, large → small)")}`, (p) => p.addEventListener("change", () => { const key = p.querySelector("input[name=k]:checked").value; const dir = Number(p.querySelector("input[name=d]:checked").value); st.o.sort = { key, dir }; emit(); draw(); }));
      } else if (kind === "group") {
        panel(btn, `<div class="cx-dd-title">Group by</div>${radio("g", "", st.groupBy || "", "None")}${radio("g", "tag", st.groupBy || "", "Tag")}${radio("g", "type", st.groupBy || "", "Type")}${radio("g", "location", st.groupBy || "", "Location (nested)")}${names.map((n) => radio("g", "prop:" + n, st.groupBy || "", esc(n))).join("")}<div class="cx-dd-sep"></div><div class="cx-dd-title">Location (nested)</div><label class="cx-dd-row"><input type="checkbox" name="skip"${st.o.locSkip !== false ? " checked" : ""}/> Ignore universes &amp; systems</label><div class="cx-dd-sep"></div><div class="cx-dd-title">Group order</div>${radio("o", "az", st.o.groupSort, "Alphabetical A → Z")}${radio("o", "za", st.o.groupSort, "Alphabetical Z → A")}${radio("o", "size", st.o.groupSort, "Largest first")}`, (p) => p.addEventListener("change", () => { st.groupBy = p.querySelector("input[name=g]:checked").value || null; st.o.groupSort = p.querySelector("input[name=o]:checked").value; const sk = p.querySelector("input[name=skip]"); if (sk) st.o.locSkip = sk.checked; emit(); draw(); }));
      } else if (kind === "size") {
        panel(btn, `<div class="cx-dd-title">Row / card size</div>${radio("s", "s", st.o.size, "Compact")}${radio("s", "m", st.o.size, "Medium")}${radio("s", "l", st.o.size, "Large")}`, (p) => p.addEventListener("change", () => { st.o.size = p.querySelector("input[name=s]:checked").value; emit(); draw(); }));
      } else if (kind === "props") {
        const on = new Set(colsCfg); const item = (k, l, c) => `<label class="cx-dd-row"><input type="checkbox" value="${esc(k)}"${on.has(k) ? " checked" : ""}/> ${esc(l)}${c ? `<span class="cx-dd-n">${c}</span>` : ""}</label>`;
        panel(btn, `<div class="cx-dd-title">Show columns</div>${item("Type", "Type")}${item("Tags", "Tags")}${stats.map((s) => item(s.name, s.name, s.count)).join("") || '<div class="cx-dim cx-dd-row">No properties on these pages</div>'}<div class="cx-dd-sep"></div><div class="cx-dd-row"><button type="button" class="cx-link" data-all="1">Show all</button><button type="button" class="cx-link" data-none="1">Hide all</button><button type="button" class="cx-link" data-reset="1">Reset</button></div>`, (p) => {
          const apply = () => { st.o.cols = [...p.querySelectorAll("input:checked")].map((i) => i.value); emit(); draw(); };
          p.addEventListener("change", apply);
          p.querySelector("[data-all]").onclick = () => { p.querySelectorAll("input").forEach((i) => (i.checked = true)); apply(); };
          p.querySelector("[data-none]").onclick = () => { p.querySelectorAll("input").forEach((i) => (i.checked = false)); apply(); };
          p.querySelector("[data-reset]").onclick = () => { st.o.cols = null; emit(); draw(); const pp = openPanel; if (pp) pp.close(); };
        });
      }
    }));
  };
  draw();
  return { redraw: draw };
}

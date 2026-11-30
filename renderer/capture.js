/** Entry point of capture.html: the small always-on-top window the global hotkey opens (also works in a normal browser tab). */
import { cx, api } from "./cx.js";
import { startIconizer } from "./icons.js";
import { mountCapture } from "./views/capture.js";
import { mountTodoCapture } from "./views/todoCapture.js";

(async function boot() {
  startIconizer();
  const ws = await api.workspace(); cx.settings = ws.settings || {}; for (const m of ws.pages || []) cx.pages.set(m.id, m); // pages are needed for @ links
  const todoMode = new URLSearchParams(location.search).get("mode") === "todo"; if (todoMode) document.title = "Quick to-do – Astratera Kodex";
  const mount = todoMode ? mountTodoCapture : mountCapture;
  const ctl = mount(document.getElementById("capture"), {
    getCurrent: async () => { const c = await api.current(); if (!c || !c.id) return null; const tg = cx.target(c.id); return { id: c.id, title: (tg && tg.title) || c.title || "Untitled", isType: !!(tg && tg.isType) }; },
    onClose: ({ saved }) => { document.body.classList.toggle("is-saved", !!saved); setTimeout(() => window.close(), saved ? 450 : 0); },
  });
  // the Electron shell calls these when the hotkey is pressed again / the window is shown again
  window.cxTap = () => ctl.tap(); window.cxFocus = () => ctl.focus();
})();

/** Cover image strip with Add / Change / Reposition / Remove. Used by type pages; the page view has its own copy of this logic. */
import { cx, api, esc } from "../cx.js";

export function mountCover(host, { get, set }) {
  host.classList.add("cx-cover-wrap");
  const draw = () => {
    const c = get();
    if (!c || !c.src) { host.innerHTML = `<div class="cx-cover-add"><button type="button" class="cx-link" data-c="change">Add cover</button></div>`; }
    else host.innerHTML = `<div class="cx-cover" style="background-image:url('${esc(cx.assetUrl(c.src))}');background-position:center ${c.posY != null ? c.posY : 50}%"></div><div class="cx-cover-tools"><button type="button" data-c="pos">Reposition</button><button type="button" data-c="change">Change</button><button type="button" data-c="remove">Remove</button></div>`;
    host.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
      if (b.dataset.c === "remove") { set(null); draw(); }
      else if (b.dataset.c === "change") { const input = document.createElement("input"); input.type = "file"; input.accept = "image/*"; input.onchange = async () => { const f = input.files[0]; if (!f) return; set({ src: await api.uploadAsset(f), posY: 50 }); draw(); }; input.click(); }
      else reposition();
    }));
  };
  const reposition = () => {
    const cover = host.querySelector(".cx-cover"); const c = get(); if (!cover || !c) return;
    cover.classList.add("is-moving"); let y = c.posY != null ? c.posY : 50;
    const down = (e) => { e.preventDefault(); const sy = e.clientY, y0 = y; const move = (ev) => { y = Math.max(0, Math.min(100, y0 - ((ev.clientY - sy) / cover.clientHeight) * 100)); cover.style.backgroundPosition = `center ${y}%`; }; const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); }; document.addEventListener("mousemove", move); document.addEventListener("mouseup", up); };
    cover.addEventListener("mousedown", down);
    const done = document.createElement("button"); done.type = "button"; done.className = "cx-cover-done"; done.textContent = "Save position";
    done.onclick = () => { cover.removeEventListener("mousedown", down); cover.classList.remove("is-moving"); done.remove(); set({ ...c, posY: Math.round(y * 10) / 10 }); };
    host.appendChild(done);
  };
  draw();
}

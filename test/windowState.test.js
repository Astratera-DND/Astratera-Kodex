const assert = require("assert"); const { restoreBounds, nextWinId, sessionFor } = require("../electron/windowState");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const D = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, { workArea: { x: 1920, y: 0, width: 1280, height: 1000 } }];
let r = restoreBounds(null, D); ok(r.width === 1100 && r.height === 800 && r.x === undefined && !r.maximized, "default without saved state");
r = restoreBounds({ x: 100, y: 80, width: 1300, height: 900, maximized: false }, D); ok(r.x === 100 && r.y === 80 && r.width === 1300 && r.height === 900, "saved bounds are used");
r = restoreBounds({ x: 2000, y: 50, width: 900, height: 700, maximized: true }, D); ok(r.x === 2000 && r.maximized === true, "second monitor + maximised kept");
r = restoreBounds({ x: 2000, y: 50, width: 900, height: 700 }, [D[0]]); ok(r.x >= 0 && r.x + r.width <= 1920, "monitor unplugged -> centred on the remaining screen: " + JSON.stringify(r));
r = restoreBounds({ x: -5000, y: -5000, width: 800, height: 600 }, D); ok(r.x >= 0 && r.y >= 0, "far off screen -> brought back");
r = restoreBounds({ x: 0, y: 0, width: 100, height: 50 }, D); ok(r.width >= 360 && r.height >= 400, "tiny sizes are raised to the minimum");
r = restoreBounds({ x: 10, y: 10, width: 5000, height: 4000 }, [D[0]]); ok(r.width === 5000 || r.width <= 1920, "oversize handled"); 
r = restoreBounds({ width: "x" }, D); ok(r.width === 1100, "garbage ignored");
// several windows: ids and the session to bring back
ok(nextWinId([]) === "2" && nextWinId(["", "2"]) === "3" && nextWinId(["2", "3", "5"]) === "4", "next free window id");
const sess = { dir: "C:\\ws", list: [{ win: "", bounds: { x: 1, y: 2, width: 800, height: 600 } }, { win: "2", bounds: null }, { win: "2" }, { win: "w 3" }, null, {}] };
const back = sessionFor(sess, "C:\\ws"); ok(back.length === 3 && back.map((e) => e.win).join() === ",2,w3", "all windows of the session, unique ids, junk dropped: " + JSON.stringify(back));
ok(sessionFor(sess, "D:\\other").length === 0 && sessionFor(null, "x").length === 0 && sessionFor({ dir: "x", list: "no" }, "x").length === 0, "another workspace / garbage: no windows");
// "Close all windows": the windows close one after the other and the quit follows – the session must keep all of them
{
  const { saveSessionLater } = require("../electron/windowState"); let saves = 0, quit = false, left = 2;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    saveSessionLater(() => saves++, { delay: 30, quitting: () => quit, count: () => left }); left = 1; saveSessionLater(() => saves++, { delay: 30, quitting: () => quit, count: () => left }); left = 0; quit = true; await wait(80);
    ok(saves === 0, "closing every window (then the quit) does not rewrite the session");
    quit = false; left = 2; saveSessionLater(() => saves++, { delay: 30, quitting: () => quit, count: () => left }); await wait(80);
    ok(saves === 1, "closing one of several windows on purpose does update the session");
    left = 0; saveSessionLater(() => saves++, { delay: 30, quitting: () => quit, count: () => left }); await wait(80);
    ok(saves === 1, "nothing left: nothing saved");
    console.log(n + " window state checks passed");
  })();
}

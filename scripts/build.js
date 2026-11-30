/** Bundles the renderer (TipTap + app code) into renderer/dist/bundle.js, and the small capture window into renderer/dist/capture.js */
try { require("./make-icons").makeIconsIfNewer(); } catch (e) { /* icons are optional */ }
const esbuild = require("esbuild");
const path = require("path");
const fs = require("fs");

const root = path.join(__dirname, "..");
fs.mkdirSync(path.join(root, "renderer", "dist"), { recursive: true });
/** schema.js is CommonJS (the importer and tests use it in Node); in the browser its require() calls must resolve to the same
 *  ES builds as the renderer's imports, otherwise two copies of ProseMirror end up in the bundle. */
const oneCopy = {
  name: "one-copy",
  setup(build) {
    build.onResolve({ filter: /^(@tiptap\/|prosemirror-)/ }, (args) => (args.kind === "require-call" ? build.resolve(args.path, { kind: "import-statement", resolveDir: args.resolveDir }) : undefined));
  },
};

esbuild.build({
  plugins: [oneCopy],
  entryPoints: { bundle: path.join(root, "renderer", "app.js"), capture: path.join(root, "renderer", "capture.js") },
  outdir: path.join(root, "renderer", "dist"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  sourcemap: true,
  logLevel: "info",
  define: { "process.env.NODE_ENV": '"production"' },
}).then(() => {
  // the online engine needs two small packages; if they are not installed yet the desktop app still builds (run  npm install  to get them)
  try { require.resolve("buffer"); require.resolve("path-browserify"); } catch (e) { console.log("Note: online engine not built (run  npm install  once to add the packages \"buffer\" and \"path-browserify\"). The desktop app is not affected."); return; }
  // online mode: the engine (store + server routes) as a browser bundle, next to the UI bundle
  const shim = (f) => path.join(root, "web", "shims", f);
  return esbuild.build({
    entryPoints: { engine: path.join(root, "web", "engine.js") },
    outdir: path.join(root, "renderer", "dist"), bundle: true, format: "iife", platform: "browser", target: "chrome120", sourcemap: false, minify: true, logLevel: "info",
    inject: [path.join(root, "web", "inject.js")],
    plugins: [{ name: "no-sync-online", setup(b) { b.onResolve({ filter: /^\.\/sync$/ }, () => ({ path: shim("stub.js") })); } }], // the desktop sync client has no place in the browser build
    alias: { fs: shim("fs.js"), path: "path-browserify", crypto: shim("crypto.js"), http: shim("stub.js"), os: shim("stub.js"), zlib: shim("stub.js"), net: shim("stub.js"), child_process: shim("stub.js"), https: shim("stub.js") },
    define: { "process.env.NODE_ENV": '"production"' },
  });
}).catch(() => process.exit(1));

#!/usr/bin/env node
/** Run the UI in a normal browser (for development and automated tests): node scripts/devserver.js <workspace> [port] */
const path = require("path");
const { createServer } = require("../src/server");

const workspaceDir = process.argv[2] || process.env.CODEX_WORKSPACE || path.join(__dirname, "..", "workspace");
const port = Number(process.argv[3] || process.env.PORT || 4173);
const srv = createServer({ workspaceDir, rendererDir: path.join(__dirname, "..", "renderer"), token: process.env.CODEX_TOKEN || "dev" });
srv.listen(port).then((p) => console.log(`Astratera Kodex dev server: http://127.0.0.1:${p}/?token=${srv.token}  (workspace ${workspaceDir})`));

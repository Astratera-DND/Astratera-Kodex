#!/usr/bin/env node
/** Usage: node src/importer/cli.js <notion-export-folder> <workspace-folder> [mapping.json] [--no-sections] [--headings]
 *  Toggles titled like a section get their role on import (--no-sections turns that off); --headings also turns matching headings into sections. */
const fs = require("fs");
const path = require("path");
const { importNotion } = require("./notion");

(async () => {
  const args = process.argv.slice(2); const flags = args.filter((a) => a.startsWith("--")); const [src, out, mappingFile] = args.filter((a) => !a.startsWith("--"));
  if (!src || !out) { console.error("usage: import <notion-export-folder> <workspace-folder> [mapping.json]"); process.exit(2); }
  const mapping = mappingFile ? JSON.parse(fs.readFileSync(mappingFile, "utf-8")) : undefined;
  const { report } = await importNotion({ srcDir: src, workspaceDir: out, mapping, sections: !flags.includes("--no-sections"), headings: flags.includes("--headings") });
  fs.writeFileSync(path.join(out, "import-report.json"), JSON.stringify(report, null, 2));
  const r = report;
  console.log(`Imported ${r.pages} pages and ${r.rows} database rows in ${r.databases.length} databases.`);
  console.log(`Assets: ${r.assets.copied} copied, ${r.assets.missing.length} missing, ${r.assets.remote} remote.`);
  console.log(`Sections: ${r.sections.toggles} toggles and ${r.sections.headings} headings on ${r.sections.pages} pages got a role`, JSON.stringify(r.sections.byRole));
  console.log("Types:", JSON.stringify(r.mapping.types));
  console.log("Unsupported:", Object.keys(r.unsupported).length ? JSON.stringify(r.unsupported) : "none");
  if (r.warnings.length) console.log("Warnings:\n  " + r.warnings.slice(0, 20).join("\n  "));
})().catch((e) => { console.error(e); process.exit(1); });

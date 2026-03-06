/**
 * CJS helper: reads a VS Code-style state.vscdb and returns requested keys as JSON.
 * Called via child_process.spawnSync so it always uses plain CJS require.
 * Uses sql.js (pure WASM) — no native binary required.
 *
 * argv[2] = db file path
 * argv[3] = comma-separated list of keys to fetch
 *
 * Prints a single JSON object { key: value, ... } to stdout.
 */
"use strict";

const fs = require("fs");

const dbPath = process.argv[2];
const keys = (process.argv[3] || "").split(",").filter(Boolean);

if (!dbPath || keys.length === 0) {
  process.stdout.write("{}");
  process.exit(0);
}

async function main() {
  try {
    const initSqlJs = require("sql.js");
    const fileBuffer = fs.readFileSync(dbPath);
    const SQL = await initSqlJs();
    const db = new SQL.Database(fileBuffer);

    const result = {};
    for (const key of keys) {
      try {
        const stmt = db.prepare("SELECT value FROM ItemTable WHERE key = ?");
        stmt.bind([key]);
        if (stmt.step()) {
          const row = stmt.getAsObject();
          const raw = row.value;
          try {
            result[key] = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8"));
          } catch {
            result[key] = typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8");
          }
        }
        stmt.free();
      } catch (_) {
        // key not found or query error — skip
      }
    }

    db.close();
    process.stdout.write(JSON.stringify(result));
    process.exit(0);
  } catch (e) {
    process.stderr.write(String(e));
    process.stdout.write("{}");
    process.exit(1);
  }
}

main();

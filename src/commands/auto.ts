import fs from "fs";
import path from "path";
import os from "os";
import { scanAllAgents, readSessionMessages } from "../lib/scanner.js";
import { saveSession, listSessions } from "../lib/store.js";
import type { AgentResult } from "../lib/scanner.js";

// ─── Config ───────────────────────────────────────────────────────────────────
const POLL_INTERVAL_MS = 30_000; // re-scan every 30 seconds

// ─── Helpers ──────────────────────────────────────────────────────────────────
function log(msg: string): void {
  const ts = new Date().toISOString().replace("T", " ").slice(0, 19);
  process.stdout.write(`[${ts}] ${msg}\n`);
}

function watchPaths(agents: AgentResult[]): string[] {
  const paths: string[] = [];
  // Claude Code: watch ~/.claude/projects
  const claudePath = path.join(os.homedir(), ".claude", "projects");
  if (fs.existsSync(claudePath)) paths.push(claudePath);
  // VS-storage agents: watch each installed agent's scan path
  for (const agent of agents) {
    if (agent.installed && agent.scanPath && fs.existsSync(agent.scanPath)) {
      if (!paths.includes(agent.scanPath)) paths.push(agent.scanPath);
    }
  }
  return paths;
}

// ─── Sync ─────────────────────────────────────────────────────────────────────
async function syncAll(): Promise<{ synced: number; skipped: number }> {
  const agents = await scanAllAgents();
  let synced = 0;
  let skipped = 0;

  for (const agent of agents) {
    if (!agent.installed) continue;

    // Read stored sessions once per agent instead of once per session file
    const stored = listSessions(agent.key);

    for (const session of agent.sessions) {
      try {
        const messages = readSessionMessages(session);

        const existing = stored.find(
          (s) => s.workspace === session.workspace && s.sourceId === session.id
        );

        if (existing && existing.messageCount === messages.length) {
          skipped++;
          continue;
        }

        const saved = saveSession(agent.name, agent.key, session.workspace, messages, existing?.id, session.id);
        // Update local snapshot so subsequent iterations reflect the new entry
        const idx = stored.findIndex((s) => s.id === saved.id);
        if (idx >= 0) stored[idx] = saved; else stored.push(saved);
        synced++;
      } catch {
        // silently skip unreadable sessions
      }
    }
  }

  return { synced, skipped };
}

// ─── Watch ────────────────────────────────────────────────────────────────────
function setupFileWatcher(watchDirs: string[], onChangeCallback: () => void): fs.FSWatcher[] {
  const watchers: fs.FSWatcher[] = [];
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const triggerSync = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onChangeCallback();
    }, 2000); // debounce 2s so rapid file changes don't spam scans
  };

  for (const dir of watchDirs) {
    try {
      const watcher = fs.watch(dir, { recursive: true }, () => {
        triggerSync();
      });
      watchers.push(watcher);
      log(`Watching: ${dir}`);
    } catch {
      log(`Could not watch (fallback to polling): ${dir}`);
    }
  }

  return watchers;
}

// ─── Command ──────────────────────────────────────────────────────────────────
export async function autoCommand(): Promise<void> {
  process.stdout.write("\n");
  process.stdout.write("  WINDBACK - Auto Sync Mode\n");
  process.stdout.write("  =========================\n");
  process.stdout.write("  Scanning all AI agent sessions and storing them in the workspace.\n");
  process.stdout.write("  Any AI with MCP access can read all sessions at any time.\n");
  process.stdout.write(`  Store: ${path.join(os.homedir(), ".windback", "workspace")}\n`);
  process.stdout.write("  Press Ctrl+C to stop.\n\n");

  // ── Initial sync ─────────────────────────────────────────────────────────
  log("Starting initial sync...");
  const initial = await syncAll();
  log(`Initial sync complete. Synced: ${initial.synced}, unchanged: ${initial.skipped}`);

  // ── Set up file watchers ─────────────────────────────────────────────────
  const agents = await scanAllAgents();
  const dirs = watchPaths(agents);
  let syncInProgress = false;

  const runSync = async () => {
    if (syncInProgress) return;
    syncInProgress = true;
    try {
      log("Change detected — syncing...");
      const result = await syncAll();
      log(`Sync complete. Synced: ${result.synced}, unchanged: ${result.skipped}`);
    } finally {
      syncInProgress = false;
    }
  };

  setupFileWatcher(dirs, () => { void runSync(); });

  // ── Fallback polling (catches anything file watchers miss) ───────────────
  const pollTimer = setInterval(() => { void runSync(); }, POLL_INTERVAL_MS);

  // ── Graceful shutdown ────────────────────────────────────────────────────
  const shutdown = () => {
    process.stdout.write("\n");
    log("Stopping auto sync. Goodbye.");
    clearInterval(pollTimer);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Keep process alive
  await new Promise<void>(() => { /* runs until killed */ });
}

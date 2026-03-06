import fs from "fs";
import path from "path";
import os from "os";
import type { SessionMessage } from "./scanner.js";

// ─── Paths ────────────────────────────────────────────────────────────────────
const STORE_DIR    = path.join(os.homedir(), ".windback", "workspace");
const SESSIONS_DIR = path.join(STORE_DIR, "sessions");
const INDEX_FILE   = path.join(STORE_DIR, "index.json");
const LEARN_FILE   = path.join(STORE_DIR, "learnings.json");

// ─── Name generation ──────────────────────────────────────────────────────────
const ADJECTIVES = [
  "swift","dark","silver","golden","iron","silent","bright","wild","deep","calm",
  "frozen","hollow","stark","sharp","noble","fierce","jade","azure","amber","crimson",
];
const NOUNS = [
  "ocean","falcon","thunder","ember","canyon","serpent","phantom","comet","harbor","wolf",
  "pilgrim","lantern","compass","tempest","ridge","viper","shadow","forge","summit","delta",
];

function generateName(): string {
  const adj  = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]!;
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)]!;
  return `${adj}-${noun}`;
}

function uniqueName(existing: StoredSessionMeta[]): string {
  const used = new Set(existing.map((s) => s.name));
  for (let i = 0; i < 50; i++) {
    const n = generateName();
    if (!used.has(n)) return n;
  }
  // extremely unlikely collision fallback
  return generateName() + "-" + Math.floor(Math.random() * 9000 + 1000);
}

// ─── Types ────────────────────────────────────────────────────────────────────
export interface StoredSessionMeta {
  id: string;
  name: string;          // readable name like "dark-ocean"
  sourceId?: string;     // original agent session file ID (for deduplication)
  agent: string;
  agentKey: string;
  workspace: string;
  messageCount: number;
  savedAt: string;
  updatedAt: string;
}

export interface StoredSession extends StoredSessionMeta {
  messages: SessionMessage[];
}

export interface Learning {
  id: string;
  agentKey: string;
  workspace?: string;
  content: string;
  tags: string[];
  savedAt: string;
}

interface SessionIndex {
  version: number;
  sessions: StoredSessionMeta[];
}

// ─── Init ─────────────────────────────────────────────────────────────────────
function ensureStore(): void {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  if (!fs.existsSync(INDEX_FILE))
    fs.writeFileSync(INDEX_FILE, JSON.stringify({ version: 1, sessions: [] }), "utf8");
  if (!fs.existsSync(LEARN_FILE))
    fs.writeFileSync(LEARN_FILE, "[]", "utf8");
  migrateMissingNames();
}

/** Back-fill `name` on sessions saved before names were introduced. */
function migrateMissingNames(): void {
  try {
    const index = readIndex();
    let changed = false;
    for (const s of index.sessions) {
      if (!s.name) {
        s.name = uniqueName(index.sessions);
        changed = true;
      }
    }
    if (changed) writeIndex(index);
  } catch { /* ignore — non-critical */ }
}

function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ─── Session index helpers ────────────────────────────────────────────────────
function readIndex(): SessionIndex {
  try { return JSON.parse(fs.readFileSync(INDEX_FILE, "utf8")) as SessionIndex; }
  catch { return { version: 1, sessions: [] }; }
}

function writeIndex(index: SessionIndex): void {
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), "utf8");
}

// ─── Learnings helpers ────────────────────────────────────────────────────────
function readLearnings(): Learning[] {
  try { return JSON.parse(fs.readFileSync(LEARN_FILE, "utf8")) as Learning[]; }
  catch { return []; }
}

function writeLearnings(list: Learning[]): void {
  fs.writeFileSync(LEARN_FILE, JSON.stringify(list, null, 2), "utf8");
}

// ─── Session API ──────────────────────────────────────────────────────────────
export function listSessions(agentKey?: string): StoredSessionMeta[] {
  ensureStore();
  const index = readIndex();
  return agentKey ? index.sessions.filter((s) => s.agentKey === agentKey) : index.sessions;
}

export function getSession(id: string): StoredSession | null {
  ensureStore();
  try { return JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, `${id}.json`), "utf8")) as StoredSession; }
  catch { return null; }
}

export function saveSession(
  agent: string, agentKey: string, workspace: string,
  messages: SessionMessage[], existingId?: string, sourceId?: string
): StoredSessionMeta {
  ensureStore();
  const index = readIndex();
  const now = new Date().toISOString();

  let meta: StoredSessionMeta | undefined = existingId
    ? index.sessions.find((s) => s.id === existingId)
    : sourceId
      ? index.sessions.find((s) => s.agentKey === agentKey && s.workspace === workspace && s.sourceId === sourceId)
      : index.sessions.find((s) => s.agentKey === agentKey && s.workspace === workspace);

  if (meta) {
    meta.messageCount = messages.length;
    meta.updatedAt = now;
  } else {
    meta = {
      id: genId(),
      name: uniqueName(index.sessions),
      sourceId,
      agent, agentKey, workspace,
      messageCount: messages.length,
      savedAt: now, updatedAt: now,
    };
    index.sessions.push(meta);
  }

  fs.writeFileSync(path.join(SESSIONS_DIR, `${meta.id}.json`), JSON.stringify({ ...meta, messages }), "utf8");
  writeIndex(index);
  return meta;
}

export function getSessionByName(name: string): StoredSession | null {
  ensureStore();
  const index = readIndex();
  const meta = index.sessions.find((s) => s.name === name);
  if (!meta) return null;
  return getSession(meta.id);
}

export function deleteSession(id: string): boolean {
  ensureStore();
  const index = readIndex();
  const idx = index.sessions.findIndex((s) => s.id === id);
  if (idx === -1) return false;
  index.sessions.splice(idx, 1);
  writeIndex(index);
  try { fs.unlinkSync(path.join(SESSIONS_DIR, `${id}.json`)); } catch { /* ok */ }
  return true;
}

export function searchSessions(query: string): Array<StoredSessionMeta & { matches: number }> {
  ensureStore();
  const index = readIndex();
  const q = query.toLowerCase();
  const results: Array<StoredSessionMeta & { matches: number }> = [];

  for (const meta of index.sessions) {
    if (
      meta.workspace.toLowerCase().includes(q) ||
      meta.agent.toLowerCase().includes(q) ||
      (meta.name ?? "").toLowerCase().includes(q)
    ) {
      results.push({ ...meta, matches: -1 }); continue;
    }
    const session = getSession(meta.id);
    if (!session) continue;
    let matches = 0;
    for (const msg of session.messages) {
      if (msg.content.toLowerCase().includes(q)) matches++;
    }
    if (matches > 0) results.push({ ...meta, matches });
  }

  return results.sort((a, b) => b.matches - a.matches);
}

// ─── Learnings API ────────────────────────────────────────────────────────────

/**
 * Store a learning/insight. Agents call this to persist knowledge for future sessions.
 */
export function saveLearning(
  agentKey: string,
  content: string,
  tags: string[] = [],
  workspace?: string
): Learning {
  ensureStore();
  const list = readLearnings();
  const learning: Learning = {
    id: genId(),
    agentKey,
    content: content.trim(),
    tags: tags.map((t) => t.toLowerCase().trim()),
    workspace,
    savedAt: new Date().toISOString(),
  };
  list.push(learning);
  writeLearnings(list);
  return learning;
}

/**
 * List all learnings, optionally filtered by agent, workspace, or tags.
 */
export function listLearnings(agentKey?: string, workspace?: string, tags?: string[]): Learning[] {
  ensureStore();
  let list = readLearnings();
  if (agentKey)  list = list.filter((l) => l.agentKey === agentKey);
  if (workspace) list = list.filter((l) => !l.workspace || l.workspace === workspace);
  if (tags?.length) {
    const t = tags.map((x) => x.toLowerCase());
    list = list.filter((l) => t.some((tag) => l.tags.includes(tag)));
  }
  return list;
}

/**
 * Return a random sample of learnings for context injection.
 * Agents call this at session start to seed their context with past knowledge.
 * Prioritises workspace-specific learnings, then fills with global ones.
 */
export function sampleLearnings(agentKey?: string, limit = 20, workspace?: string): Learning[] {
  ensureStore();
  let all = readLearnings();
  if (agentKey) all = all.filter((l) => l.agentKey === agentKey);

  // Separate workspace-specific and global learnings
  const specific = workspace ? all.filter((l) => l.workspace === workspace)   : [];
  const global   = workspace ? all.filter((l) => !l.workspace || l.workspace !== workspace) : all;

  // Take all workspace-specific first, fill remaining slots with shuffled globals
  const shuffled = [...global].sort(() => Math.random() - 0.5);
  return [...specific, ...shuffled].slice(0, limit);
}

/**
 * Full-text search across learning content and tags.
 */
export function searchLearnings(query: string): Learning[] {
  ensureStore();
  const q = query.toLowerCase();
  return readLearnings().filter(
    (l) =>
      l.content.toLowerCase().includes(q) ||
      l.tags.some((t) => t.includes(q)) ||
      (l.workspace ?? "").toLowerCase().includes(q)
  );
}

/**
 * Delete a learning by ID.
 */
export function deleteLearning(id: string): boolean {
  ensureStore();
  const list = readLearnings();
  const idx = list.findIndex((l) => l.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  writeLearnings(list);
  return true;
}

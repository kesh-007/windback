import fs from "fs";
import path from "path";
import os from "os";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { AGENTS, getAgentPaths } from "./data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQLITE_READER = path.join(__dirname, "sqlite-reader.cjs");

export interface AgentSession {
  id: string;
  workspace: string;
  lastModified: Date;
  messageCount?: number;
  filePath: string;
  source?: string; // 'claude' | 'cursor' | 'copilot' | 'windsurf'
}

export interface AgentResult {
  name: string;
  key: string;
  installed: boolean;
  sessions: AgentSession[];
  scanPath: string;
}

function safeReadDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function safeStat(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function safeReadJson(filePath: string): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function decodeWorkspacePath(raw: string): string {
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.replace(/^file:\/\/\/?/, "").replace(/\//g, path.sep);
  } catch {
    return raw;
  }
}

function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export { timeAgo };

// ─── Claude Code ──────────────────────────────────────────────────────────────

function scanClaudeCode(): AgentResult {
  const scanPath = path.join(os.homedir(), ".claude", "projects");
  const result: AgentResult = {
    name: "Claude Code",
    key: "claude",
    installed: false,
    sessions: [],
    scanPath,
  };

  const projectDirs = safeReadDir(scanPath);
  if (projectDirs.length === 0) return result;

  result.installed = true;

  for (const projectDir of projectDirs) {
    const projectPath = path.join(scanPath, projectDir);
    const stat = safeStat(projectPath);
    if (!stat?.isDirectory()) continue;

    const jsonlFiles = safeReadDir(projectPath).filter((f) =>
      f.endsWith(".jsonl")
    );

    for (const jsonlFile of jsonlFiles) {
      const filePath = path.join(projectPath, jsonlFile);
      const fileStat = safeStat(filePath);
      if (!fileStat) continue;

      let messageCount = 0;
      try {
        const content = fs.readFileSync(filePath, "utf8");
        messageCount = content.split("\n").filter((l) => l.trim()).length;
      } catch {
        messageCount = 0;
      }

      // decode the project dir name back to a path
      const workspacePath = decodeURIComponent(
        projectDir.replace(/\//g, path.sep)
      ).replace(/^-/, "/");

      result.sessions.push({
        id: jsonlFile.replace(".jsonl", ""),
        workspace: workspacePath || projectDir,
        lastModified: fileStat.mtime,
        messageCount,
        filePath,
      });
    }
  }

  result.sessions.sort(
    (a, b) => b.lastModified.getTime() - a.lastModified.getTime()
  );
  return result;
}

// ─── Workspace-storage-based agents (Cursor, VS Code Copilot, Windsurf) ───────

function scanWorkspaceStorage(
  name: string,
  key: string,
  storageDir: string
): AgentResult {
  const result: AgentResult = {
    name,
    key,
    installed: false,
    sessions: [],
    scanPath: storageDir,
  };

  const entries = safeReadDir(storageDir);
  if (entries.length === 0) return result;

  result.installed = true;

  for (const entry of entries) {
    const entryPath = path.join(storageDir, entry);
    const stat = safeStat(entryPath);
    if (!stat?.isDirectory()) continue;

    const workspaceJson = path.join(entryPath, "workspace.json");
    const meta = safeReadJson(workspaceJson);
    let workspacePath = entry;

    if (meta) {
      const folder =
        (meta["folder"] as string) ||
        (meta["workspace"] as string) ||
        (meta["0"] as string);
      if (folder) workspacePath = decodeWorkspacePath(folder);
    }

    // use latest file mtime inside the entry dir as last-active
    let lastModified = stat.mtime;
    for (const f of safeReadDir(entryPath)) {
      const s = safeStat(path.join(entryPath, f));
      if (s && s.mtime > lastModified) lastModified = s.mtime;
    }

    result.sessions.push({
      id: entry,
      workspace: workspacePath,
      lastModified,
      filePath: entryPath,
      source: key,
    });
  }

  result.sessions.sort(
    (a, b) => b.lastModified.getTime() - a.lastModified.getTime()
  );
  return result;
}

// ─── Platform paths ───────────────────────────────────────────────────────────

function appDataDir(): string {
  if (process.platform === "win32") {
    return process.env["APPDATA"] ?? path.join(os.homedir(), "AppData", "Roaming");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support");
  }
  return path.join(os.homedir(), ".config");
}

// ─── Session message reader ───────────────────────────────────────────────────

export interface SessionMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
}

// ── SQLite helper: spawns a CJS child process so the native addon always loads ─

interface SqliteDb {
  get: (key: string) => unknown;
  getMany: (keys: string[]) => Record<string, unknown>;
  close: () => void;
}

function openVscdb(dbPath: string): SqliteDb | null {
  if (!fs.existsSync(dbPath)) return null;
  // Verify the helper script exists
  if (!fs.existsSync(SQLITE_READER)) return null;

  const getMany = (keys: string[]): Record<string, unknown> => {
    const result = spawnSync(process.execPath, [SQLITE_READER, dbPath, keys.join(",")], {
      encoding: "utf8",
      timeout: 10000,
    });
    if (result.error || result.status !== 0) return {};
    try { return JSON.parse(result.stdout) as Record<string, unknown>; } catch { return {}; }
  };

  return {
    get(key: string) { return getMany([key])[key] ?? null; },
    getMany,
    close() { /* no-op: no persistent connection */ },
  };
}

// ── Helpers to extract text from unknown chat item shapes ──────────────────────

function extractText(item: unknown): string {
  if (typeof item === "string") return item;
  if (typeof item !== "object" || !item) return "";
  const o = item as Record<string, unknown>;
  // common field names across tools
  const text =
    (o["inputText"] as string) ||
    (o["text"] as string) ||
    (o["content"] as string) ||
    (o["prompt"] as string) ||
    (o["message"] as string) ||
    (o["query"] as string) ||
    "";
  if (text) return text;
  // content may be an array of parts  (OpenAI / Anthropic style)
  if (Array.isArray(o["content"])) {
    return (o["content"] as Array<Record<string, unknown>>)
      .map((c) => (typeof c["text"] === "string" ? c["text"] : ""))
      .join("");
  }
  return "";
}

// ── Primary reader: chatSessions/ folder (Copilot .jsonl delta + Cursor .json) ──

interface VscdbChatRequest {
  requestId?: string;
  message?: { text?: string };
  response?: Array<{
    kind?: string;
    value?: string;
    toolName?: string;
    name?: string;
    input?: unknown;
    // toolInvocationSerialized fields (VS Code Copilot JSONL)
    invocationMessage?: string | { value?: string };
    toolId?: string;
    toolCallId?: string;
  }>;
}

/** Extract SessionMessages from a finalized array of requests */
function messagesFromRequests(requests: VscdbChatRequest[]): SessionMessage[] {
  const messages: SessionMessage[] = [];
  for (const req of requests) {
    const userText = req.message?.text?.trim();
    if (userText) messages.push({ role: "user", content: userText });

    if (!Array.isArray(req.response)) continue;

    const aiParts: string[] = [];
    const toolCalls: string[] = [];

    for (const part of req.response) {
      // AI text: VS Code Copilot JSONL uses "markdownContent";
      // older .json format (Cursor) uses kind=undefined or kind=""
      if (
        (part.kind === "markdownContent" || part.kind === undefined || part.kind === "") &&
        typeof part.value === "string" && part.value.trim()
      ) {
        aiParts.push(part.value);
      }
      // Tool calls - old Cursor format
      if (part.kind === "toolCall" || part.kind === "tool") {
        const toolName = (part.toolName ?? part.name ?? "tool") as string;
        toolCalls.push(`[Tool: ${toolName}]`);
      }
      // Tool calls - VS Code Copilot JSONL format
      if (part.kind === "toolInvocationSerialized") {
        const msgField = part.invocationMessage as { value?: string } | string | undefined;
        const msgText = typeof msgField === "string"
          ? msgField
          : (typeof msgField === "object" && msgField !== null ? (msgField.value ?? "") : "");
        const toolLabel = msgText.trim() || (part.toolId as string | undefined) || "tool";
        toolCalls.push(`[Tool: ${toolLabel.substring(0, 80)}]`);
      }
    }

    const aiText = aiParts.join("").trim();
    if (aiText) messages.push({ role: "assistant", content: aiText });

    for (const tc of toolCalls) {
      messages.push({ role: "tool", content: tc });
    }
  }
  return messages;
}

/**
 * Parse VS Code Copilot's delta-encoded .jsonl chat session file.
 *
 * Each line is one of:
 *   kind=0  full initial snapshot  (requests: [] initially)
 *   kind=1  scalar field update    (k=path, v=value)
 *   kind=2  array / object update  (k=path, v=newValue)
 *
 * We only need:
 *   kind=2, k=["requests"]          → push new request objects into the list
 *   kind=2, k=["requests", N, "response"] → overwrite response for request[N]
 */
function readChatSessionJsonl(filePath: string): SessionMessage[] {
  let raw: string;
  try { raw = fs.readFileSync(filePath, "utf8"); } catch { return []; }

  const requests: VscdbChatRequest[] = [];

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj: Record<string, unknown>;
    try { obj = JSON.parse(trimmed) as Record<string, unknown>; } catch { continue; }

    const kind = obj["kind"] as number;
    const k = obj["k"] as unknown[] | undefined;
    const v = obj["v"];

    if (kind === 2 && Array.isArray(k)) {
      if (k.length === 1 && k[0] === "requests" && Array.isArray(v)) {
        // Append new request objects (each has message + initial response)
        requests.push(...(v as VscdbChatRequest[]));
      } else if (
        k.length === 3 &&
        k[0] === "requests" &&
        k[2] === "response" &&
        Array.isArray(v)
      ) {
        // Overwrite the response array for a specific request index
        const idx = k[1] as number;
        if (requests[idx]) requests[idx].response = v as VscdbChatRequest["response"];
      }
    }
  }

  return messagesFromRequests(requests);
}

/** Legacy plain-JSON session file (Cursor writes these) */
interface LegacyChatSessionFile {
  version?: number;
  requests?: Array<{
    message?: { text?: string };
    response?: Array<{ value?: string; kind?: string; toolName?: string }>;
  }>;
}

function readChatSessionJson(filePath: string): SessionMessage[] {
  let session: LegacyChatSessionFile;
  try { session = JSON.parse(fs.readFileSync(filePath, "utf8")) as LegacyChatSessionFile; } catch { return []; }
  if (!Array.isArray(session.requests)) return [];
  return messagesFromRequests(session.requests as VscdbChatRequest[]);
}

function readChatSessionFiles(workspaceDir: string): SessionMessage[] {
  const sessionsDir = path.join(workspaceDir, "chatSessions");
  if (!fs.existsSync(sessionsDir)) return [];

  const messages: SessionMessage[] = [];

  const files = safeReadDir(sessionsDir)
    .filter((f) => f.endsWith(".json") || f.endsWith(".jsonl"))
    .map((f) => ({ f, mtime: safeStat(path.join(sessionsDir, f))?.mtime ?? new Date(0) }))
    .sort((a, b) => a.mtime.getTime() - b.mtime.getTime()); // oldest first

  for (const { f } of files) {
    const filePath = path.join(sessionsDir, f);
    const msgs = f.endsWith(".jsonl")
      ? readChatSessionJsonl(filePath)
      : readChatSessionJson(filePath);
    messages.push(...msgs);
  }

  return messages;
}

// ── GitHub Copilot content-file fallback (no SQLite) ──────────────────────────

function readCopilotContentFiles(workspaceDir: string): SessionMessage[] {
  const messages: SessionMessage[] = [];
  const base = path.join(workspaceDir, "GitHub.copilot-chat", "chat-session-resources");
  if (!fs.existsSync(base)) return messages;
  for (const sid of safeReadDir(base)) {
    const sidPath = path.join(base, sid);
    if (!safeStat(sidPath)?.isDirectory()) continue;
    for (const tid of safeReadDir(sidPath)) {
      const contentFile = path.join(sidPath, tid, "content.txt");
      if (!fs.existsSync(contentFile)) continue;
      try {
        const text = fs.readFileSync(contentFile, "utf8").trim();
        if (text) messages.push({ role: "tool", content: `[${tid.split("__")[0]}]\n${text}` });
      } catch { /* skip */ }
    }
  }
  return messages;
}

// ── Read from VS Code / Cursor / Windsurf workspace directory ────────────────

function readWorkspaceMessages(workspaceDir: string, agentKey: string): SessionMessage[] {
  // ── Primary: chatSessions/*.json — full conversations (user + AI) ──────────
  const chatMessages = readChatSessionFiles(workspaceDir);
  if (chatMessages.length > 0) return chatMessages;

  // ── Fallback: SQLite state.vscdb ─────────────────────────────────────────
  const dbPath = path.join(workspaceDir, "state.vscdb");
  if (!fs.existsSync(dbPath)) return [];

  const db = openVscdb(dbPath);

  // No SQLite binary — fall back to content files for Copilot
  if (!db) {
    const fallback = readCopilotContentFiles(workspaceDir);
    if (fallback.length > 0) return fallback;
    return [{
      role: "system",
      content:
        "⚠  Could not read the SQLite database (state.vscdb) for this workspace.\n" +
        "The database may be locked, corrupted, or inaccessible.",
    }];
  }

  try {
    const messages: SessionMessage[] = [];

    // Fetch all needed keys in ONE child-process call
    const keysToFetch = [
      "chat.ChatSessionStore.index",
      "memento/interactive-session",
      "composer.composerData",
      "aiService.prompts",
      "aiService.generations",
    ];
    const data = db.getMany(keysToFetch);
    db.close();

    // ── 1. Session list as context header ────────────────────────────────────
    const idx = data["chat.ChatSessionStore.index"] as {
      entries?: Record<string, { title?: string; lastMessageDate?: number }>;
    } | null | undefined;
    if (idx?.entries) {
      const sessions = Object.values(idx.entries)
        .filter((s) => s.title)
        .sort((a, b) => (b.lastMessageDate ?? 0) - (a.lastMessageDate ?? 0))
        .map((s, i) => `  ${i + 1}. ${s.title}`);
      if (sessions.length) {
        messages.push({
          role: "system",
          content: `Chat sessions in this workspace:\n${sessions.join("\n")}`,
        });
      }
    }

    // ── 2. Cursor: composer sessions metadata ────────────────────────────────
    if (agentKey === "cursor") {
      const composerData = data["composer.composerData"] as {
        allComposers?: Array<{ name?: string; subtitle?: string; lastUpdatedAt?: number }>;
      } | null | undefined;
      if (composerData?.allComposers) {
        const named = composerData.allComposers
          .filter((c) => c.name)
          .sort((a, b) => (b.lastUpdatedAt ?? 0) - (a.lastUpdatedAt ?? 0));
        if (named.length) {
          messages.push({
            role: "system",
            content:
              "Composer (Agent) sessions:\n" +
              named.map((c) => `  • ${c.name}${c.subtitle ? `  \u2014  ${c.subtitle}` : ""}`).join("\n"),
          });
        }
      }
    }

    // ── 3. Cursor: aiService.prompts (user) + aiService.generations (AI) ─────
    if (agentKey === "cursor") {
      const prompts = data["aiService.prompts"];
      const generations = data["aiService.generations"];
      const pArr = Array.isArray(prompts) ? (prompts as unknown[]) : null;
      const gArr = Array.isArray(generations) ? (generations as unknown[]) : null;

      if (pArr && pArr.length > 0) {
        const len = Math.max(pArr.length, gArr?.length ?? 0);
        for (let i = 0; i < len; i++) {
          if (i < pArr.length) {
            const t = extractText(pArr[i]);
            if (t.trim()) messages.push({ role: "user", content: t });
          }
          if (gArr && i < gArr.length) {
            const t = extractText(gArr[i]);
            if (t.trim()) messages.push({ role: "assistant", content: t });
          }
        }
      }
    }

    // ── 3b. VS Code Copilot: aiService.prompts (user) + aiService.generations (AI) ──
    if (agentKey === "copilot") {
      const prompts = data["aiService.prompts"];
      const generations = data["aiService.generations"];
      const pArr = Array.isArray(prompts) ? (prompts as unknown[]) : null;
      const gArr = Array.isArray(generations) ? (generations as unknown[]) : null;

      if (pArr && pArr.length > 0) {
        const len = Math.max(pArr.length, gArr?.length ?? 0);
        for (let i = 0; i < len; i++) {
          if (i < pArr.length) {
            const t = extractText(pArr[i]);
            if (t.trim()) messages.push({ role: "user", content: t });
          }
          if (gArr && i < gArr.length) {
            const t = extractText(gArr[i]);
            if (t.trim()) messages.push({ role: "assistant", content: t });
          }
        }
      }
    }

    // ── 4. Interactive session history (Windsurf / Cursor chat, but NOT Copilot) ────
    // Note: Skip this for Copilot since we already got all messages from aiService
    if (agentKey !== "copilot") {
      const interactive = data["memento/interactive-session"] as Record<string, unknown> | null | undefined;
      if (interactive) {
        const history = (interactive["history"] as Record<string, unknown[]>) ?? {};
        const allInputs: unknown[] = [
          ...(history["copilot"] ?? []),
          ...(history["panel"] ?? []),
          ...(history["editor"] ?? []),
          ...(history["terminal"] ?? []),
        ];
        for (const item of allInputs) {
          const t = extractText(item);
          if (t.trim()) messages.push({ role: "user", content: t });
        }
      }
    }

    // ── 5. Copilot tool outputs (content.txt side-files) ─────────────────────
    if (agentKey === "copilot") {
      const contentFiles = readCopilotContentFiles(workspaceDir);
      messages.push(...contentFiles);
    }

    if (messages.length === 0) {
      messages.push({
        role: "system",
        content:
          "No message history found in this workspace session.\n\n" +
          "Messages are recorded as you use the AI chat panel.",
      });
    }

    return messages;
  } catch {
    return [];
  }
}

// ── Claude Code JSONL reader ───────────────────────────────────────────────────

/**
 * Serialize a Claude content block array into a readable string.
 * Captures ALL block types so nothing is lost:
 *   - text         → raw text
 *   - tool_use     → [Tool: name]\n<json input>
 *   - tool_result  → [Tool Result]\n<output text>
 */
function extractClaudeContent(rawContent: unknown): string {
  if (typeof rawContent === "string") return rawContent;
  if (!Array.isArray(rawContent)) return "";

  const parts: string[] = [];
  for (const block of rawContent as Array<Record<string, unknown>>) {
    const type = block["type"] as string | undefined;

    if (type === "text" && typeof block["text"] === "string") {
      parts.push(block["text"]);

    } else if (type === "tool_use") {
      const name = (block["name"] as string) ?? "tool";
      const input = block["input"];
      const inputStr = input != null ? JSON.stringify(input, null, 2) : "";
      parts.push(`[Tool: ${name}]\n${inputStr}`);

    } else if (type === "tool_result") {
      const resultContent = block["content"];
      let resultText = "";
      if (typeof resultContent === "string") {
        resultText = resultContent;
      } else if (Array.isArray(resultContent)) {
        resultText = (resultContent as Array<Record<string, unknown>>)
          .map((c) => (typeof c["text"] === "string" ? c["text"] : ""))
          .join("");
      }
      if (resultText.trim()) parts.push(`[Tool Result]\n${resultText}`);

    } else if (typeof block["text"] === "string") {
      // unknown block with a text field — capture it
      parts.push(block["text"]);
    }
  }
  return parts.join("\n\n").trim();
}

function readClaudeJsonl(filePath: string): SessionMessage[] {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split("\n").filter((l) => l.trim());
    const messages: SessionMessage[] = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line) as Record<string, unknown>;
        const msg = obj["message"] as Record<string, unknown> | undefined;
        if (!msg) continue;
        const role = (msg["role"] as string) ?? "user";
        const content = extractClaudeContent(msg["content"]);
        if (content.trim()) {
          messages.push({ role: role as SessionMessage["role"], content });
        }
      } catch { /* skip malformed line */ }
    }
    return messages;
  } catch {
    return [];
  }
}

// ── Public dispatcher ──────────────────────────────────────────────────────────

export function readSessionMessages(session: AgentSession): SessionMessage[] {
  // Claude Code — plain JSONL
  if (session.filePath.endsWith(".jsonl")) {
    return readClaudeJsonl(session.filePath);
  }

  // VS Code-style workspace storage directory
  const stat = safeStat(session.filePath);
  if (stat?.isDirectory()) {
    return readWorkspaceMessages(session.filePath, session.source ?? "");
  }

  return [];
}

// ── Session transfer / export ──────────────────────────────────────────────────

export type ExportFormat = "markdown" | "json" | "prompt";

/**
 * Exports a session's messages to a file so they can be fed into another agent.
 *
 * Formats:
 *  markdown  – clean .md file you can open or paste as context in any chat UI
 *  json      – raw SessionMessage[] array for programmatic use
 *  prompt    – a single block of text formatted as a system prompt / context
 *              (paste at the top of a new chat to "continue" the conversation)
 *
 * Returns the absolute path of the written file.
 */
export function exportSession(
  session: AgentSession,
  messages: SessionMessage[],
  format: ExportFormat = "markdown",
  destDir?: string
): string {
  const outDir = destDir ?? path.join(os.homedir(), "Documents", "windback-exports");
  fs.mkdirSync(outDir, { recursive: true });

  const agentLabel = (session.source ?? "unknown").replace(/[^a-z0-9]/gi, "-");
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const wsLabel = path.basename(session.workspace).replace(/[^a-z0-9]/gi, "-").slice(0, 30);
  const baseName = `${agentLabel}_${wsLabel}_${ts}`;

  let content: string;
  let ext: string;

  if (format === "json") {
    content = JSON.stringify(messages, null, 2);
    ext = "json";
  } else if (format === "prompt") {
    // Ready-to-paste system prompt for continuing in another agent
    const lines: string[] = [
      `You are continuing a conversation that was started in ${session.source ?? "another AI agent"}.`,
      `Workspace: ${session.workspace}`,
      `Session ID: ${session.id}`,
      `Total messages: ${messages.length}`,
      ``,
      `Below is the full conversation history. Pick up from where it left off:`,
      ``,
      `---`,
    ];
    for (const msg of messages) {
      const label = msg.role === "user" ? "USER" : msg.role === "assistant" ? "ASSISTANT" : msg.role.toUpperCase();
      lines.push(`\n[${label}]\n${msg.content}\n`);
    }
    lines.push("---");
    lines.push("");
    lines.push("Continue assisting the user based on the context above.");
    content = lines.join("\n");
    ext = "txt";
  } else {
    // markdown (default)
    const lines: string[] = [
      `# Session Export`,
      ``,
      `| Field | Value |`,
      `|---|---|`,
      `| **Agent** | ${session.source ?? "unknown"} |`,
      `| **Workspace** | ${session.workspace} |`,
      `| **Session ID** | ${session.id} |`,
      `| **Exported** | ${new Date().toLocaleString()} |`,
      `| **Messages** | ${messages.length} |`,
      ``,
      `---`,
      ``,
    ];
    for (const msg of messages) {
      if (msg.role === "user") {
        lines.push(`### You`);
      } else if (msg.role === "assistant") {
        lines.push(`### AI`);
      } else {
        lines.push(`### ${msg.role.toUpperCase()}`);
      }
      lines.push(``);
      lines.push(msg.content);
      lines.push(``);
      lines.push(`---`);
      lines.push(``);
    }
    content = lines.join("\n");
    ext = "md";
  }

  const outPath = path.join(outDir, `${baseName}.${ext}`);
  fs.writeFileSync(outPath, content, "utf8");
  return outPath;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Storage paths differ slightly per OS but share the same sub-structure.
 *
 *  Windows : %APPDATA%\<App>\User\workspaceStorage
 *  macOS   : ~/Library/Application Support/<App>/User/workspaceStorage
 *  Linux   : ~/.config/<App>/User/workspaceStorage
 *
 * `appDataDir()` already returns the right base, so we just vary the app name.
 * On Linux, VS Code ships as "Code", "Code - OSS", or "VSCodium" depending on
 * the distro package. We try all candidates and use the first that exists.
 */
function resolveStoragePath(appData: string, ...candidates: string[]): string {
  for (const candidate of candidates) {
    const p = path.join(appData, candidate, "User", "workspaceStorage");
    if (fs.existsSync(p)) return p;
  }
  // Fall back to first candidate even if absent (scanWorkspaceStorage handles missing dirs)
  return path.join(appData, candidates[0]!, "User", "workspaceStorage");
}

export async function scanAllAgents(): Promise<AgentResult[]> {
  const appData = appDataDir();
  const results: AgentResult[] = [];

  for (const agent of AGENTS) {
    if (!agent.enabled) continue;

    if (agent.type === "claude-code") {
      results.push(scanClaudeCode());
    } else if (agent.type === "workspace-storage") {
      const candidates = getAgentPaths(agent);
      const storagePath = resolveStoragePath(appData, ...candidates);
      results.push(scanWorkspaceStorage(agent.name, agent.key, storagePath));
    }
  }

  return results;
}

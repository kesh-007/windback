import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema, ListToolsRequestSchema,
  RootsListChangedNotificationSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  listSessions, getSession, getSessionByName, saveSession, deleteSession, searchSessions,
  saveLearning, listLearnings, sampleLearnings, searchLearnings, deleteLearning,
} from "../lib/store.js";
import type { SessionMessage } from "../lib/scanner.js";

// ─── Active workspace roots from client (via roots/list) ──────────────────────
let activeRoots: string[] = [];

function uriToPath(uri: string): string {
  // Convert file:///C:/foo  →  C:/foo
  return uri.replace(/^file:\/\/\/?/, "").replace(/\//g, "/");
}

async function fetchRoots(server: Server): Promise<void> {
  try {
    const result = await server.listRoots();
    activeRoots = result.roots.map((r) => uriToPath(r.uri));
  } catch {
    activeRoots = [];
  }
}

/** Sort sessions so those matching any active root come first */
function prioritiseByRoots<T extends { workspace: string }>(items: T[]): T[] {
  if (activeRoots.length === 0) return items;
  return [...items].sort((a, b) => {
    const aMatch = activeRoots.some((r) => a.workspace.startsWith(r) || r.startsWith(a.workspace));
    const bMatch = activeRoots.some((r) => b.workspace.startsWith(r) || r.startsWith(b.workspace));
    if (aMatch && !bMatch) return -1;
    if (!aMatch && bMatch) return 1;
    return 0;
  });
}

// ─── Tool definitions ─────────────────────────────────────────────────────────
const TOOLS = [
  // Sessions
  {
    name: "list_sessions",
    description: "List all sessions saved in the unified workspace. Filter by agent key.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agent: { type: "string", description: "Filter by agent key: claude | cursor | copilot | windsurf" },
      },
    },
  },
  {
    name: "read_session",
    description: "Read the full message history of a stored session. Accepts the session ID or the readable name (e.g. 'dark-ocean').",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Session ID or readable name (e.g. 'dark-ocean') from list_sessions" },
      },
      required: ["id"],
    },
  },
  {
    name: "save_session",
    description: "Save or update a session in the unified workspace. Upserts by agentKey+workspace.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agent:     { type: "string", description: "Agent display name, e.g. 'Claude Code'" },
        agentKey:  { type: "string", description: "Agent key: claude | cursor | copilot | windsurf" },
        workspace: { type: "string", description: "Absolute workspace/project path" },
        messages: {
          type: "array",
          description: "Array of {role, content} message objects",
          items: { type: "object", properties: { role: { type: "string" }, content: { type: "string" } }, required: ["role","content"] },
        },
        id:       { type: "string", description: "Optional existing session ID to update in-place" },
        sourceId: { type: "string", description: "Original agent session file ID for deduplication (pass the agent's own session ID)" },
      },
      required: ["agent", "agentKey", "workspace", "messages"],
    },
  },
  {
    name: "delete_session",
    description: "Remove a session from the unified workspace.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Session ID to delete" },
      },
      required: ["id"],
    },
  },
  {
    name: "search_sessions",
    description: "Search sessions by workspace path, agent name, or message content.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query string" },
      },
      required: ["query"],
    },
  },

  // Learnings
  {
    name: "save_learning",
    description:
      "Store a learning or insight so all agents can benefit from it. " +
      "Call this whenever you discover something worth remembering: a pattern that works, " +
      "a pitfall to avoid, a user preference, or any reusable knowledge.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agentKey:  { type: "string", description: "Your agent key: claude | cursor | copilot | windsurf" },
        content:   { type: "string", description: "The learning text — be specific and actionable" },
        tags:      { type: "array", items: { type: "string" }, description: "Optional tags for categorisation, e.g. ['typescript','debugging']" },
        workspace: { type: "string", description: "Optional workspace path if this learning is project-specific" },
      },
      required: ["agentKey", "content"],
    },
  },
  {
    name: "sample_learnings",
    description:
      "Get a sample set of stored learnings to inject into your context at session start. " +
      "Call this at the beginning of each session to load relevant knowledge from past work. " +
      "Returns workspace-specific learnings first, then global ones.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agentKey:  { type: "string", description: "Your agent key to prioritise your own learnings" },
        workspace: { type: "string", description: "Current workspace path to prioritise project-specific learnings" },
        limit:     { type: "number", description: "Max number of learnings to return (default 20)" },
      },
    },
  },
  {
    name: "list_learnings",
    description: "List stored learnings. Filter by agent, workspace, or tags.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agentKey:  { type: "string", description: "Filter by agent key" },
        workspace: { type: "string", description: "Filter by workspace path" },
        tags:      { type: "array", items: { type: "string" }, description: "Filter by tags (any match)" },
      },
    },
  },
  {
    name: "search_learnings",
    description: "Full-text search across all stored learnings (content, tags, workspace).",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query" },
      },
      required: ["query"],
    },
  },
  {
    name: "delete_learning",
    description: "Remove a learning by ID.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Learning ID to delete" },
      },
      required: ["id"],
    },
  },
] as const;

// ─── Response helpers ─────────────────────────────────────────────────────────
function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}
function fail(msg: string) {
  return { content: [{ type: "text" as const, text: msg }], isError: true as const };
}

// ─── Server ───────────────────────────────────────────────────────────────────
export async function mcpCommand(): Promise<void> {
  const server = new Server(
    { name: "windback", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  // Refresh roots whenever the client workspace changes
  server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
    await fetchRoots(server);
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: a } = req.params;
    const args = (a ?? {}) as Record<string, unknown>;

    // Use first active root as default workspace when caller doesn't specify one
    const rootWorkspace = activeRoots[0] as string | undefined;

    switch (name) {
      // ── Sessions ──────────────────────────────────────────────────────────
      case "list_sessions": {
        const sessions = listSessions(args.agent as string | undefined);
        return ok(prioritiseByRoots(sessions));
      }

      case "read_session": {
        const idOrName = args.id as string;
        const s = getSession(idOrName) ?? getSessionByName(idOrName);
        return s ? ok(s) : fail(`Session not found: ${idOrName}`);
      }

      case "save_session":
        return ok(saveSession(
          args.agent     as string,
          args.agentKey  as string,
          (args.workspace as string | undefined) ?? rootWorkspace ?? "",
          args.messages  as SessionMessage[],
          args.id        as string | undefined,
          args.sourceId  as string | undefined,
        ));

      case "delete_session":
        return deleteSession(args.id as string)
          ? ok({ deleted: args.id })
          : fail(`Session not found: ${args.id as string}`);

      case "search_sessions":
        return ok(prioritiseByRoots(searchSessions(args.query as string)));

      // ── Learnings ─────────────────────────────────────────────────────────
      case "save_learning":
        return ok(saveLearning(
          args.agentKey  as string,
          args.content   as string,
          (args.tags     as string[] | undefined) ?? [],
          (args.workspace as string | undefined) ?? rootWorkspace,
        ));

      case "sample_learnings":
        return ok(sampleLearnings(
          args.agentKey  as string | undefined,
          (args.limit    as number | undefined) ?? 20,
          (args.workspace as string | undefined) ?? rootWorkspace,
        ));

      case "list_learnings":
        return ok(listLearnings(
          args.agentKey  as string | undefined,
          (args.workspace as string | undefined) ?? rootWorkspace,
          args.tags      as string[] | undefined,
        ));

      case "search_learnings":
        return ok(searchLearnings(args.query as string));

      case "delete_learning":
        return deleteLearning(args.id as string)
          ? ok({ deleted: args.id })
          : fail(`Learning not found: ${args.id as string}`);

      default:
        return fail(`Unknown tool: ${name}`);
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Fetch workspace roots from client after connecting
  await fetchRoots(server);
}

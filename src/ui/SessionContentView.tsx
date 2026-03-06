import React, { useState, useCallback, useEffect, useRef } from "react";
import { Box, Text, Static, useInput } from "ink";
import type { AgentSession, SessionMessage, ExportFormat } from "../lib/scanner.js";
import { exportSession, readSessionMessages } from "../lib/scanner.js";
import { saveSession, saveLearning } from "../lib/store.js";
import { MessageStats, analyzeMessages } from "./MessageStats.js";

const DIM    = "gray";
const ACCENT = "white";
const MUTED  = "#555555";

function hr(width: number): string { return "─".repeat(width); }

// Derive simple tags from a workspace path (last 2 path segments)
function tagsFromWorkspace(ws: string): string[] {
  return ws.replace(/\\/g, "/").split("/").filter(Boolean).slice(-2).map((s) => s.toLowerCase());
}

// Build a brief auto-summary from messages for use as a learning
function buildLearningSummary(workspace: string, messages: SessionMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  const preview   = firstUser ? firstUser.content.slice(0, 200).replace(/\n+/g, " ") : "(no messages)";
  const ws        = workspace.length > 60 ? "..." + workspace.slice(-57) : workspace;
  return `[${ws}] ${preview}`;
}

interface SessionContentProps {
  session: AgentSession;
  initialMessages: SessionMessage[];
  agentName: string;
  agentKey: string;
  onBack: () => void;
  onQuit: () => void;
}

export function SessionContentView({
  session, initialMessages, agentName, agentKey, onBack, onQuit,
}: SessionContentProps): React.ReactElement {
  const [messages,       setMessages]       = useState<SessionMessage[]>(initialMessages);
  const [refreshStatus,  setRefreshStatus]  = useState<"idle" | "refreshed" | "no-change">("idle");
  const [statusMsg,      setStatusMsg]      = useState<string | null>(null);
  const messagesRef = useRef(messages);

  useEffect(() => {
    setMessages(initialMessages);
    setStatusMsg(null);
    setRefreshStatus("idle");
    messagesRef.current = initialMessages;
  }, [session.id]);

  useEffect(() => { messagesRef.current = messages; }, [messages]);

  function flash(msg: string, ms = 3500): void {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), ms);
  }

  const doRefresh = useCallback(() => {
    const fresh = readSessionMessages(session);
    const added = fresh.length - messagesRef.current.length;
    messagesRef.current = fresh;
    setMessages(fresh);
    setRefreshStatus(added > 0 ? "refreshed" : "no-change");
    setTimeout(() => setRefreshStatus("idle"), 2500);
  }, [session]);

  const doExport = useCallback((format: ExportFormat) => {
    try {
      const outPath = exportSession(session, messagesRef.current, format);
      flash(`Exported (${format}): ${outPath}`);
    } catch (e) {
      flash(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [session]);

  const doSave = useCallback(() => {
    try {
      const meta = saveSession(agentName, agentKey, session.workspace, messagesRef.current, undefined, session.id);
      flash(`Saved: "${meta.name}"  ${meta.messageCount} msgs  (id: ${meta.id})`);
    } catch (e) {
      flash(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [agentName, agentKey, session]);

  const doLearn = useCallback(() => {
    try {
      const content = buildLearningSummary(session.workspace, messagesRef.current);
      const tags    = tagsFromWorkspace(session.workspace);
      const learning = saveLearning(agentKey, content, tags, session.workspace);
      flash(`Learning saved: ${learning.id}`);
    } catch (e) {
      flash(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [agentKey, session]);

  useInput((input, key) => {
    if (input === "q" || (key.ctrl && input === "c")) { onQuit();  return; }
    if (key.escape || input === "h" || key.backspace) { onBack();  return; }
    if (input === "e") { doExport("markdown"); return; }
    if (input === "E") { doExport("prompt");   return; }
    if (input === "r") { doRefresh();           return; }
    if (input === "s") { doSave();              return; }
    if (input === "l") { doLearn();             return; }
  });

  const roleColor = (role: SessionMessage["role"]) => {
    if (role === "user")      return "cyan";
    if (role === "assistant") return "green";
    if (role === "tool")      return "yellow";
    if (role === "system")    return "magenta";
    return DIM as string;
  };
  const roleLabel = (role: SessionMessage["role"]) => {
    if (role === "user")      return "YOU";
    if (role === "assistant") return "AI";
    if (role === "tool")      return "TOOL";
    if (role === "system")    return "INFO";
    return (role as string).toUpperCase();
  };

  const ws = session.workspace;

  return (
    <>
      <Box flexDirection="column" paddingLeft={2} paddingTop={1} marginBottom={1}>
        <Text bold color={ACCENT}>SESSION DETAILS</Text>
        <Text color={DIM}>{hr(72)}</Text>
        <Box><Text color="white">Agent:     </Text><Text color={ACCENT}>{agentName}</Text></Box>
        <Box><Text color="white">Workspace: </Text><Text color="cyan">{ws.length > 52 ? "..." + ws.slice(-52) : ws}</Text></Box>
        <Box><Text color="white">Session:   </Text><Text color={MUTED}>{session.id}</Text></Box>
        <Box><Text color="white">Messages:  </Text><Text color="yellow" bold>{messages.length}</Text></Box>
        <Box><Text color="white">Modified:  </Text><Text color={MUTED}>{session.lastModified.toLocaleString()}</Text></Box>
      </Box>

      <Text color={DIM}>{hr(72)}</Text>

      <Box flexDirection="column" paddingLeft={2} paddingTop={1} marginBottom={1}>
        <Text bold color={ACCENT}>CONVERSATION</Text>
        <Text color={DIM}>{hr(72)}</Text>
      </Box>

      <MessageStats stats={analyzeMessages(messages)} />
      <Text color={DIM}>{hr(72)}</Text>

      {messages.length === 0 ? (
        <Box paddingLeft={4} marginTop={1}>
          <Text color={DIM}>No readable messages found in this session.</Text>
        </Box>
      ) : (
        <Static items={messages}>
          {(msg, i) => {
            const preview = msg.content.length > 1400
              ? msg.content.slice(0, 1400) + "\n...[truncated]"
              : msg.content;
            return (
              <Box key={i} flexDirection="column" marginBottom={1} paddingLeft={4}>
                <Text color={roleColor(msg.role)} bold>{roleLabel(msg.role)}</Text>
                <Box paddingLeft={2}><Text color="white" wrap="wrap">{preview}</Text></Box>
                {i < messages.length - 1 && <Text color={MUTED}>  ─</Text>}
              </Box>
            );
          }}
        </Static>
      )}

      <Box flexDirection="column" paddingLeft={2} paddingTop={1}>
        <Text color={DIM}>{hr(72)}</Text>

        <Box marginBottom={1}>
          <Text color="white">Messages: </Text>
          <Text color="yellow" bold>{messages.length}</Text>
          {refreshStatus === "refreshed"  && <Text color="cyan">   refreshed</Text>}
          {refreshStatus === "no-change"  && <Text color={MUTED}>   up to date</Text>}
        </Box>

        {statusMsg && (
          <Box paddingLeft={2} marginBottom={1}>
            <Text color="green">{statusMsg}</Text>
          </Box>
        )}

        <Text color={DIM}>{hr(72)}</Text>

        <Box paddingLeft={2} flexDirection="column" marginBottom={1}>
          <Text color={ACCENT} bold>COMMANDS</Text>
          <Box marginTop={0}>
            <Text color={MUTED}>[e] export md   </Text>
            <Text color={MUTED}>[E] export prompt   </Text>
            <Text color={MUTED}>[r] refresh</Text>
          </Box>
          <Box>
            <Text color="cyan">[s] save to workspace   </Text>
            <Text color="magenta">[l] save learning</Text>
          </Box>
          <Box>
            <Text color={MUTED}>[esc/h] back   [q] quit</Text>
          </Box>
        </Box>
      </Box>
    </>
  );
}

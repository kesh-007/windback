import React, { useState, useCallback } from "react";
import { Box, Text, useInput } from "ink";
import type { AgentResult, AgentSession } from "../lib/scanner.js";
import { timeAgo } from "../lib/scanner.js";

const DIM = "gray";
const ACCENT = "white";
const MUTED = "#555555";

const COL_WORKSPACE = 46;
const COL_MSG = 8;

function padEnd(str: string, len: number): string {
  if (str.length >= len) return str.slice(0, len - 1) + " ";
  return str + " ".repeat(len - str.length);
}

function padStart(str: string, len: number): string {
  if (str.length >= len) return str.slice(0, len);
  return " ".repeat(len - str.length) + str;
}

function hr(width: number): string {
  return "─".repeat(width);
}

interface SessionDetailProps {
  agent: AgentResult;
  onBack: () => void;
  onQuit: () => void;
  onOpenSession: (session: AgentSession) => void;
}

export function SessionDetailView({
  agent,
  onBack,
  onQuit,
  onOpenSession,
}: SessionDetailProps): React.ReactElement {
  const [cursor, setCursor] = useState(0);

  const sessions = agent.sessions;
  const pageSize = 16;
  const pageStart = Math.max(0, cursor - Math.floor(pageSize / 2));
  const visible = sessions.slice(pageStart, pageStart + pageSize);

  const navigate = useCallback(
    (delta: number) => {
      setCursor((c) => Math.max(0, Math.min(sessions.length - 1, c + delta)));
    },
    [sessions.length]
  );

  useInput((input, key) => {
    if (input === "q" || (key.ctrl && input === "c")) { onQuit(); return; }
    if (key.escape || input === "\x1b" || input === "h" || key.backspace) { onBack(); return; }
    if (key.upArrow || input === "k") { navigate(-1); return; }
    if (key.downArrow || input === "j") { navigate(1); return; }
    if (key.return && sessions[cursor]) { onOpenSession(sessions[cursor]!); return; }
  });

  if (sessions.length === 0) {
    return (
      <Box flexDirection="column" paddingLeft={2} paddingTop={1}>
        <Box marginBottom={1}>
          <Text bold color={ACCENT}>{agent.name.toUpperCase()}</Text>
          <Text color={DIM}>  no sessions found</Text>
        </Box>
        <Text color={DIM}>{hr(64)}</Text>
        <Box marginTop={1} paddingLeft={2}>
          <Text color={DIM}>📁 scan path: {agent.scanPath}</Text>
        </Box>
        <Box marginTop={2} paddingLeft={2}>
          <Text color={MUTED}>[esc] back  [q] quit</Text>
        </Box>
      </Box>
    );
  }

  const hasMessages = sessions.some((s) => s.messageCount !== undefined);

  return (
    <Box flexDirection="column" paddingLeft={2} paddingTop={1}>
      {/* header */}
      <Box marginBottom={1}>
        <Text bold color={ACCENT}>{agent.name.toUpperCase()}</Text>
        <Text color={DIM}>  {sessions.length} session{sessions.length !== 1 ? "s" : ""}</Text>
      </Box>
      <Text color={DIM}>{hr(72)}</Text>

      {/* column headers */}
      <Box paddingLeft={2} marginTop={1}>
        <Text color={MUTED}>{padEnd("WORKSPACE", COL_WORKSPACE)}</Text>
        {hasMessages && <Text color={MUTED}>{padStart("MSG", COL_MSG)}</Text>}
        <Text color={MUTED}>{"  "}{"LAST ACTIVE"}</Text>
      </Box>
      <Box paddingLeft={2}>
        <Text color={MUTED}>{hr(COL_WORKSPACE + (hasMessages ? COL_MSG : 0) + 16)}</Text>
      </Box>

      {/* session rows */}
      {visible.map((session: AgentSession, i: number) => {
        const absoluteIndex = pageStart + i;
        const isSelected = absoluteIndex === cursor;
        const ws = session.workspace;
        const truncated = ws.length > COL_WORKSPACE - 2
          ? "..." + ws.slice(-(COL_WORKSPACE - 5))
          : ws;

        return (
          <Box key={session.id} paddingLeft={2}>
            <Text color={isSelected ? ACCENT : DIM} bold={isSelected}>
              {isSelected ? "> " : "  "}
            </Text>
            <Text color={isSelected ? ACCENT : "white"} bold={isSelected}>
              {padEnd(truncated, COL_WORKSPACE - 2)}
            </Text>
            {hasMessages && (
              <Text color={isSelected ? ACCENT : DIM}>
                {padStart(
                  session.messageCount !== undefined
                    ? String(session.messageCount)
                    : "--",
                  COL_MSG
                )}
              </Text>
            )}
            <Text color={isSelected ? ACCENT : DIM}>
              {"  "}{timeAgo(session.lastModified)}
            </Text>
          </Box>
        );
      })}

      {/* scroll indicator */}
      {sessions.length > pageSize && (
        <Box paddingLeft={2} marginTop={1}>
          <Text color={MUTED}>
            {pageStart + 1}-{Math.min(pageStart + pageSize, sessions.length)} / {sessions.length}
          </Text>
        </Box>
      )}

      {/* footer */}
      <Box paddingLeft={2} marginTop={1}>
        <Text color={MUTED}>{hr(COL_WORKSPACE + (hasMessages ? COL_MSG : 0) + 16)}</Text>
      </Box>
      <Box paddingLeft={2} marginBottom={1}>
        <Text color={DIM}>📁 Agent: {agent.name}  |  Location: {agent.scanPath}</Text>
      </Box>
      <Box paddingLeft={2} marginBottom={1} flexDirection="column">
        <Text color={ACCENT} bold>⌨️  COMMANDS</Text>
        <Box>
          <Text color={MUTED}>[↑/k] previous   [↓/j] next   [enter] view messages   [esc] back   [q] quit</Text>
        </Box>
      </Box>
    </Box>
  );
}

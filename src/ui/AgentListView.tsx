import React from "react";
import { Box, Text, useInput } from "ink";
import type { AgentResult } from "../lib/scanner.js";
import { timeAgo } from "../lib/scanner.js";

const DIM = "gray";
const ACCENT = "white";
const MUTED = "#555555";
const NOT_INSTALLED = "#444444";

const COL_AGENT = 30;
const COL_SESSIONS = 10;
const COL_LAST = 12;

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

interface AgentListProps {
  agents: AgentResult[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onNavigate: (delta: number) => void;
  onQuit: () => void;
}

export function AgentListView({
  agents,
  selectedIndex,
  onSelect,
  onNavigate,
  onQuit,
}: AgentListProps): React.ReactElement {
  useInput((input, key) => {
    if (input === "q" || (key.ctrl && input === "c")) { onQuit(); return; }
    if (key.upArrow || input === "k") { onNavigate(-1); return; }
    if (key.downArrow || input === "j") { onNavigate(1); return; }
    if (key.return) { onSelect(selectedIndex); return; }
  });

  const totalSessions = agents.reduce((acc, a) => acc + a.sessions.length, 0);

  return (
    <Box flexDirection="column" paddingLeft={2} paddingTop={1}>
      {/* header */}
      <Box marginBottom={1}>
        <Text bold color={ACCENT}>🤖 WINDBACK - AI AGENT SESSION MANAGER</Text>
      </Box>
      <Box>
        <Text color={DIM}>Version 1.0  |  Total Sessions: {totalSessions}  |  Agents: {agents.length}</Text>
      </Box>
      <Text color={DIM}>{hr(72)}</Text>

      {/* column headers */}
      <Box paddingLeft={2} marginTop={1}>
        <Text color={MUTED}>{padEnd("AGENT", COL_AGENT)}</Text>
        <Text color={MUTED}>{padStart("SESSIONS", COL_SESSIONS)}</Text>
        <Text color={MUTED}>{"  "}{padEnd("LAST ACTIVE", COL_LAST)}</Text>
      </Box>
      <Box paddingLeft={2}>
        <Text color={MUTED}>{hr(COL_AGENT + COL_SESSIONS + COL_LAST + 4)}</Text>
      </Box>

      {/* agent rows */}
      {agents.map((agent, i) => {
        const isSelected = i === selectedIndex;
        const installed = agent.installed;
        const lastSession = agent.sessions[0];
        const lastActive = lastSession
          ? timeAgo(lastSession.lastModified)
          : "--";

        return (
          <Box key={agent.key} paddingLeft={2}>
            <Text color={isSelected ? ACCENT : DIM} bold={isSelected}>
              {isSelected ? "> " : "  "}
            </Text>
            <Box
              borderStyle={undefined}
              flexDirection="row"
            >
              <Text
                color={installed ? (isSelected ? ACCENT : "white") : NOT_INSTALLED}
                bold={isSelected}
              >
                {padEnd(agent.name, COL_AGENT - 2)}
              </Text>
              <Text color={installed ? (isSelected ? ACCENT : DIM) : NOT_INSTALLED}>
                {padStart(String(agent.sessions.length), COL_SESSIONS)}
              </Text>
              <Text color={installed ? (isSelected ? ACCENT : DIM) : NOT_INSTALLED}>
                {"  "}{lastActive}
              </Text>
            </Box>
          </Box>
        );
      })}

      {/* footer */}
      <Box paddingLeft={2} marginTop={1}>
        <Text color={MUTED}>{hr(COL_AGENT + COL_SESSIONS + COL_LAST + 4)}</Text>
      </Box>
      <Box paddingLeft={2} marginBottom={1}>
        <Text color={DIM}>
          📊 {totalSessions} sessions  |  ✓ {agents.filter((a) => a.installed).length} installed  |  ✗ {agents.filter((a) => !a.installed).length} not found
        </Text>
      </Box>
      <Box paddingLeft={2} marginBottom={1} flexDirection="column">
        <Text color={ACCENT} bold>⌨️  NAVIGATION</Text>
        <Box>
          <Text color={MUTED}>[↑/k] previous   [↓/j] next   [enter] open agent   [q] quit</Text>
        </Box>
      </Box>
    </Box>
  );
}

import React from "react";
import { Box, Text } from "ink";
import type { SessionMessage } from "../lib/scanner.js";

const DIM = "gray";
const ACCENT = "white";
const MUTED = "#555555";

export interface MessageStatsData {
  totalMessages: number;
  userMessages: number;
  assistantMessages: number;
  toolMessages: number;
  systemMessages: number;
  hasToolCalls: boolean;
}

export function analyzeMessages(messages: SessionMessage[]): MessageStatsData {
  let userCount = 0;
  let assistantCount = 0;
  let toolCount = 0;
  let systemCount = 0;
  let hasToolCalls = false;

  for (const msg of messages) {
    if (msg.role === "user") userCount++;
    else if (msg.role === "assistant") assistantCount++;
    else if (msg.role === "tool") {
      toolCount++;
      hasToolCalls = true;
    }
    else if (msg.role === "system") systemCount++;

    // Detect tool call patterns in content
    if (
      msg.content.includes("<tool_use>") ||
      msg.content.includes("tool_use") ||
      msg.content.includes("```bash") ||
      msg.content.includes("```shell") ||
      msg.content.includes("```python") ||
      msg.content.includes("[External Tool]") ||
      msg.content.includes("[Tool:")
    ) {
      hasToolCalls = true;
    }
  }

  return {
    totalMessages: messages.length,
    userMessages: userCount,
    assistantMessages: assistantCount,
    toolMessages: toolCount,
    systemMessages: systemCount,
    hasToolCalls,
  };
}

interface MessageStatsProps {
  stats: MessageStatsData;
}

export function MessageStats({ stats }: MessageStatsProps): React.ReactElement {
  return (
    <Box flexDirection="column" paddingLeft={2} marginBottom={1}>
      <Text bold color={ACCENT}>📊 CONVERSATION STATISTICS</Text>
      <Box marginTop={0}>
        <Text color="white">
          Total: <Text bold color="yellow">{stats.totalMessages}</Text>
          {" | "}
          User: <Text bold color="cyan">{stats.userMessages}</Text>
          {" | "}
          AI: <Text bold color="green">{stats.assistantMessages}</Text>
          {stats.toolMessages > 0 && (
            <>
              {" | "}
              Tools: <Text bold color="magenta">{stats.toolMessages}</Text>
            </>
          )}
          {stats.systemMessages > 0 && (
            <>
              {" | "}
              System: <Text bold color="#888">{stats.systemMessages}</Text>
            </>
          )}
        </Text>
      </Box>
      {stats.hasToolCalls && (
        <Box marginTop={0}>
          <Text color="magenta">🔧 Tool calls detected in conversation</Text>
        </Box>
      )}
    </Box>
  );
}

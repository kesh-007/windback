import React, { useState, useEffect } from "react";
import { Box, Text } from "ink";

const DIM = "gray";
const ACCENT = "white";

export function LoadingView(): React.ReactElement {
  const [dots, setDots] = useState(".");
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const t = setInterval(() => {
      setDots((d) => (d.length >= 3 ? "." : d + "."));
    }, 300);

    const stageTimer = setTimeout(() => setStage(1), 1500);
    const stageTimer2 = setTimeout(() => setStage(2), 3000);

    return () => {
      clearInterval(t);
      clearTimeout(stageTimer);
      clearTimeout(stageTimer2);
    };
  }, []);

  const stages = [
    "🤖 Initializing WINDBACK",
    "🔍 Scanning agent sessions",
    "📊 Analyzing workspace data",
  ];

  return (
    <Box flexDirection="column" paddingTop={2} paddingLeft={2}>
      <Text bold color={ACCENT}>WINDBACK - AI Agent Session Manager</Text>
      <Box marginTop={2} flexDirection="column">
        <Text color={DIM}>{stages[stage]}{dots}</Text>
      </Box>
      <Box marginTop={1}>
        <Text color={DIM}>
          {stage === 0 && "Initializing application..."}
          {stage === 1 && "Searching for Claude Code, Cursor, VS Code, and Windsurf sessions..."}
          {stage === 2 && "Loading workspace metadata and message counts..."}
        </Text>
      </Box>
    </Box>
  );
}

import React, { useState, useCallback } from "react";
import { useApp } from "ink";
import type { AgentResult, AgentSession, SessionMessage } from "../lib/scanner.js";
import { readSessionMessages } from "../lib/scanner.js";
import { LoadingView } from "./LoadingView.js";
import { AgentListView } from "./AgentListView.js";
import { SessionDetailView } from "./SessionDetailView.js";
import { SessionContentView } from "./SessionContentView.js";

export { LoadingView };

function deriveAgentKey(agentName: string): string {
  const n = agentName.toLowerCase();
  if (n.includes("cursor")) return "cursor";
  if (n.includes("windsurf")) return "windsurf";
  if (n.includes("claude")) return "claude";
  return "copilot";
}

interface AppProps {
  agents: AgentResult[];
}

export function SessionsApp({ agents }: AppProps): React.ReactElement {
  const { exit } = useApp();
  const [view, setView] = useState<"list" | "detail" | "content">("list");
  const [selectedAgent, setSelectedAgent] = useState(0);
  const [agentIndex, setAgentIndex] = useState(0);
  const [activeSession, setActiveSession] = useState<AgentSession | null>(null);
  const [activeMessages, setActiveMessages] = useState<SessionMessage[]>([]);

  const handleNavigate = useCallback(
    (delta: number) => {
      setSelectedAgent((i) => Math.max(0, Math.min(agents.length - 1, i + delta)));
    },
    [agents.length]
  );

  const handleSelect = useCallback((index: number) => {
    setAgentIndex(index);
    setView("detail");
  }, []);

  const handleOpenSession = useCallback((session: AgentSession) => {
    setActiveSession(session);
    setActiveMessages(readSessionMessages(session));
    setView("content");
  }, []);

  if (view === "content" && activeSession) {
    return (
      <SessionContentView
        session={activeSession}
        initialMessages={activeMessages}
        agentName={agents[agentIndex]?.name ?? ""}
        agentKey={deriveAgentKey(agents[agentIndex]?.name ?? "")}
        onBack={() => setView("detail")}
        onQuit={() => exit()}
      />
    );
  }

  if (view === "detail") {
    return (
      <SessionDetailView
        agent={agents[agentIndex]!}
        onBack={() => setView("list")}
        onQuit={() => exit()}
        onOpenSession={handleOpenSession}
      />
    );
  }

  return (
    <AgentListView
      agents={agents}
      selectedIndex={selectedAgent}
      onSelect={handleSelect}
      onNavigate={handleNavigate}
      onQuit={() => exit()}
    />
  );
}

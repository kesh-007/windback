/**
 * Agent Configuration Data
 * 
 * This file contains all agent definitions with their platform-specific paths.
 * Users can modify this file to:
 * - Add new agents
 * - Change agent names and keys
 * - Update storage paths for different platforms
 * - Enable/disable agents
 */

export interface AgentConfig {
  name: string;
  key: string;
  type: "workspace-storage" | "claude-code";
  enabled: boolean;
  platforms: {
    win32?: string[];
    darwin?: string[];
    linux?: string[];
  };
}

/**
 * Agent configurations
 * 
 * For workspace-storage agents (Cursor, Copilot, Windsurf):
 * - The paths are relative to the platform's app data directory
 * - Multiple paths are checked in order (first found is used)
 * - Each path should NOT include "User/workspaceStorage" (auto-appended)
 * 
 * For claude-code agents:
 * - The path is ~/.claude/projects (hardcoded)
 */
export const AGENTS: AgentConfig[] = [
  {
    name: "Claude Code",
    key: "claude",
    type: "claude-code",
    enabled: true,
    platforms: {
      win32: [], // Handled internally via ~/.claude
      darwin: [],
      linux: [],
    },
  },
  {
    name: "Cursor",
    key: "cursor",
    type: "workspace-storage",
    enabled: true,
    platforms: {
      win32: ["Cursor"],
      darwin: ["Cursor"],
      linux: ["Cursor"],
    },
  },
  {
    name: "GitHub Copilot (VS Code)",
    key: "copilot",
    type: "workspace-storage",
    enabled: true,
    platforms: {
      win32: ["Code"],
      darwin: ["Code"],
      linux: ["Code", "Code - OSS", "VSCodium", "code-oss"],
    },
  },
  {
    name: "Windsurf",
    key: "windsurf",
    type: "workspace-storage",
    enabled: true,
    platforms: {
      win32: ["Windsurf"],
      darwin: ["Windsurf"],
      linux: ["Windsurf"],
    },
  },

  // Add new agents below:
  // {
  //   name: "Your Agent Name",
  //   key: "your-agent-key",
  //   type: "workspace-storage",
  //   enabled: true,
  //   platforms: {
  //     win32: ["AppName"],
  //     darwin: ["AppName"],
  //     linux: ["AppName"],
  //   },
  // },
];

/**
 * Get enabled agents for the current platform
 */
export function getEnabledAgents(): AgentConfig[] {
  return AGENTS.filter((agent) => agent.enabled);
}

/**
 * Get storage paths for an agent on current platform
 */
export function getAgentPaths(agent: AgentConfig): string[] {
  const platform = process.platform as "win32" | "darwin" | "linux";
  return agent.platforms[platform] || [];
}

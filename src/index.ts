#!/usr/bin/env node
import { Command } from "commander";
import { sessionsCommand } from "./commands/sessions.js";
import { mcpCommand } from "./commands/mcp.js";
import { autoCommand } from "./commands/auto.js";

const program = new Command();

program
  .name("windback")
  .description("AI agent session viewer and unified session workspace")
  .version("1.0.0");

program
  .command("sessions")
  .description("Browse and export AI agent sessions")
  .action(sessionsCommand);

program
  .command("mcp")
  .description("Start the MCP server for unified session access")
  .action(mcpCommand);

program
  .command("auto")
  .description("Watch all AI agent sessions and auto-sync them to the workspace")
  .action(autoCommand);

program.parse();

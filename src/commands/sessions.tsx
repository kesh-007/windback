import React from "react";
import { render } from "ink";
import { scanAllAgents } from "../lib/scanner.js";
import { SessionsApp, LoadingView } from "../ui/SessionsApp.js";

export async function sessionsCommand(): Promise<void> {
  // show loading while scanning
  const { unmount } = render(<LoadingView />);

  try {
    const agents = await scanAllAgents();
    unmount();
    render(<SessionsApp agents={agents} />);
  } catch (err) {
    unmount();
    const msg = err instanceof Error ? err.message : String(err);
    render(<>{msg}</>);
    process.exit(1);
  }
}

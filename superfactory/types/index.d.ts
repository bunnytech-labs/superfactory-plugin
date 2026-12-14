/** One of the agents at work, as the agent's terminal-status route says it. */
export type Agent = {
  name: string;
  taskId?: string;
  title?: string;
  state: "working" | "waiting" | "needs_you" | "queued";
  machine?: string;
  url?: string;
};

/** What the band and the pane show: the agent's GET /hooks/terminal-status answer (TerminalStatus). */
export type Status = {
  project?: { id: string; name: string };
  session: { name: string; url?: string };
  webUrl?: string;
  agents: Agent[];
  needsYou: number;
  held: number;
};

declare module "claude-code" {
  interface PluginState {
    superfactory: { status: Shaped<Status | null> };
  }
}

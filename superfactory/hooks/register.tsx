// superfactory-claude's mod (docs/superfactory-claude.md): Superfactory beside a person's own Claude. A band
// above the prompt (the project, its agents at work, what needs you, Open Superfactory), a pane of the
// running agents, each a link to its page, and /superfactory (superfactory-command.ts). What they show comes
// from the session's agent (GET /hooks/terminal-status), asked every few seconds; outside a
// superfactory-claude session the band only says that /superfactory sets the project up.
import type { Register } from "claude-code";

import type { Agent, Status } from "../types";
import { fetchStatus, isWebPage, keepStatus, lastStatus, openInBrowser, statusSource } from "./status";
import { registerSuperfactoryCommand, SUPERFACTORY_COMMAND } from "./superfactory-command";

const PANE = "superfactory-agents";
const POLL_MS = 5_000;
/** Refusals in a row that mean the session ended: one alone may be the agent restarting. */
const ENDED_AFTER_REFUSALS = 2;
const STATE_WORDS: Record<Agent["state"], string> = {
  working: "working",
  waiting: "waiting",
  needs_you: "needs you",
  queued: "queued",
};

/** "Superfactory · shop · 3 working · 1 needs you". */
function summary(now: Status): string {
  const working = now.agents.filter((agent) => agent.state === "working").length;
  return [
    "Superfactory",
    now.project?.name,
    working ? `${working} working` : "no agent working",
    now.needsYou ? `${now.needsYou} needs you` : undefined,
    now.held ? `${now.held} ${now.held === 1 ? "message waits" : "messages wait"} till you exit` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const register: Register = (on) => {
  /** This is a superfactory-claude session: its agent answers its status. */
  let linked = false;
  let polling: { cancel: () => void } | undefined;

  registerSuperfactoryCommand(on);

  on("session.start", async ($, e, next) => {
    await $.command.register(SUPERFACTORY_COMMAND);
    const source = await statusSource($).catch(() => undefined);
    if (source) {
      linked = true;
      let refusals = 0;
      let ended = false;
      const refresh = async () => {
        const now = await fetchStatus($, source);
        refusals = now === "refused" ? refusals + 1 : 0;
        if (refusals >= ENDED_AFTER_REFUSALS) {
          ended = true;
          polling?.cancel();
        } else if (now && now !== "refused") await keepStatus($, now);
      };
      await refresh();
      if (!ended) polling = $.clock.every(POLL_MS, () => void refresh());
    }
    return next(e);
  });

  on("session.end", async (_$, e, next) => {
    polling?.cancel();
    polling = undefined;
    return next(e);
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    const { Box, Button, Text } = $.ui.resolve(e);
    if (!linked) return <Text dimColor>Superfactory · /superfactory sets up this project</Text>;
    const now = await lastStatus($);
    if (!now) return next(e);
    const { webUrl } = now;
    return (
      <Box>
        <Text dimColor>{summary(now)} </Text>
        {webUrl && <Button key="open" label="Open Superfactory" onPress={() => openInBrowser($, webUrl)} />}
        <Button
          key="agents"
          label="Agents"
          onPress={() => $.ui.open({ id: PANE, title: "Superfactory agents" })}
        />
      </Box>
    );
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Link, Text } = $.ui.resolve(e);
    const agents = (await lastStatus($))?.agents ?? [];
    return (
      <Box flexDirection="column">
        {agents.length === 0 && <Text dimColor>No agent is at work.</Text>}
        {agents.map((agent) => (
          <Box key={agent.taskId ?? agent.name}>
            {agent.url && isWebPage(agent.url) ? (
              <Link href={agent.url} label={agent.name} />
            ) : (
              <Text bold>{agent.name}</Text>
            )}
            {agent.title && <Text> {agent.title}</Text>}
            <Text dimColor> · {[STATE_WORDS[agent.state], agent.machine].filter(Boolean).join(" · ")}</Text>
          </Box>
        ))}
      </Box>
    );
  });
};

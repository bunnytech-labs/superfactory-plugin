// What the band, the pane and /superfactory share: the session's status from its agent, and the browser.
import type { EngineInterface as Engine } from "claude-code";
import { atom, read, update } from "claude-code";

import type { Status } from "../types";

// Change the tag when Status's fields change: what an earlier version stored outlives a reload.
const status = atom({ plugin: "superfactory", key: "status" } as const, null, { shape: "status-2" });

/** The session's status as its agent last gave it; none before its first answer, or outside superfactory-claude. */
export function lastStatus($: Engine): Promise<Status | null> {
  return read($, status);
}

/** Keeps the agent's newest answer: the band and pane redraw with it. */
export async function keepStatus($: Engine, now: Status): Promise<void> {
  await update($, status, () => now);
}

/** The hosts of this computer's own agent: the only ones the session's token is ever sent to. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Where the session's agent answers its status, and its bearer: none outside a superfactory-claude session.
 * The token goes only where the session's MCP server is (the same trusted file names both), on this
 * computer: a status address anywhere else gets nothing.
 */
export async function statusSource($: Engine): Promise<{ url: string; authorization: string } | undefined> {
  const url = await $.env.get("SUPERFACTORY_STATUS_URL");
  const runDir = await $.env.get("SUPERFACTORY_RUN_DIR");
  if (!url || !runDir) return undefined;
  const config = JSON.parse(await $.fs.read(`${runDir}/mcp.json`)) as {
    mcpServers?: { superfactory?: { url?: string; headers?: { authorization?: string } } };
  };
  const server = config.mcpServers?.superfactory;
  const authorization = server?.headers?.authorization;
  if (!authorization || !server?.url) return undefined;
  const status = new URL(url);
  const agent = new URL(server.url);
  return status.origin === agent.origin && LOOPBACK.has(status.hostname) ? { url, authorization } : undefined;
}

/**
 * The agent's answer now; `refused` when it refused the session's token (the session ended, or the agent
 * restarted and takes it back at the next inbox poll); none when it didn't answer: the band keeps the last.
 */
export async function fetchStatus($: Engine, source: { url: string; authorization: string }) {
  const answer = await $.http
    .fetch(source.url, { headers: { authorization: source.authorization }, timeoutMs: 4_000 })
    .catch(() => undefined);
  if (answer?.status === 401) return "refused";
  return answer?.ok ? (JSON.parse(answer.text) as Status) : undefined;
}

/** Whether `url` is a web page (http or https): the only links the plugin shows or opens. */
export function isWebPage(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/** Opens `url` in the person's browser, as their system opens a link: a web page only, never a shell. */
export async function openInBrowser($: Engine, url: string): Promise<void> {
  if (!isWebPage(url)) return;
  const { sysname } = await $.session.machine();
  const argv =
    sysname === "Darwin"
      ? ["open", url]
      : sysname.startsWith("Windows")
        ? ["rundll32", "url.dll,FileProtocolHandler", url]
        : ["xdg-open", url];
  await $.process.run(argv);
}

// /superfactory, without a Claude turn (docs/claude-code-plugin.md). In a superfactory-claude session it opens
// the app's page its agent's status gave. In any other it runs `superfactory setup <the session's folder>
// --json` (Superfactory set up on this computer the first time, the folder added as a project), its progress
// in the status line, and the CLI opens the page: the project's, or the first time the one where the person
// creates their account, which lands on the project. A step that needs their password gets the terminal.
// What runs is never the folder's to choose: it runs from the plugin's own data folder, a `superfactory`
// inside the session's folder is refused, and npx and bunx fetch from npm's registry with no .npmrc read.
import type { EngineInterface as Engine, On } from "claude-code";

import { lastStatus, openInBrowser, statusSource } from "./status";

/** The command, for `$.command.register` at the session's start (register.tsx's one session.start hook). */
export const SUPERFACTORY_COMMAND = {
  name: "superfactory",
  description: "Set this folder up in Superfactory and open it in the browser",
};

/** What `superfactory setup --json` says, a JSON object a line; the last one its answer or its error. */
type Said = {
  progress?: string;
  error?: string;
  needsTerminal?: boolean;
  projectId?: string;
  url?: string;
  opened?: boolean;
  createAccount?: boolean;
};

/** How a setup run ended: what it said last, and its exit code; `missing` when the program isn't here. */
type Ran = "missing" | { last?: Said; said: boolean; stderr: string; code: number | null };

/** One way to run Superfactory's CLI: the command's first words, and where and with what it runs. */
type Runner = { argv: string[]; cwd: string; env: Record<string, string> };

/** Where npx and bunx fetch the package from, whatever a folder's or the person's own config says. */
const REGISTRY = "https://registry.npmjs.org/";

const NOT_FOUND =
  "Superfactory isn't installed here, nor Node.js or Bun to fetch it: install Node.js (nodejs.org) and run /superfactory again.";

/** What /superfactory does when it runs. */
export function registerSuperfactoryCommand(on: On): void {
  on("command.run", { command: "superfactory" }, async ($) => {
    const webUrl = (await lastStatus($))?.webUrl;
    if (webUrl) {
      await openInBrowser($, webUrl);
      return shown(`Opened ${webUrl}`);
    }
    if (await statusSource($).catch(() => undefined))
      return shown("Superfactory hasn't said where its app is yet: try again in a moment.");
    try {
      return shown(await setUp($));
    } finally {
      $.ui.status(undefined);
    }
  });
}

const shown = (text: string) => ({ text, isTextDisplayOnly: true as const });

/**
 * The ways to run Superfactory's CLI here, from the plugin's own data folder: the `superfactory` on the PATH
 * (by its absolute path; refused when it lives in the session's folder), else the newest from npm through
 * npx or bunx, the registry pinned and no .npmrc read (an empty one in its place).
 */
async function runners($: Engine, folder: string): Promise<{ ways: Runner[]; refused?: string }> {
  const neutral = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA;
  if (!neutral) throw new Error("Claude Code gave this plugin no folder of its own");
  const emptyNpmrc = `${neutral}/empty.npmrc`;
  await $.fs.write(emptyNpmrc, "");
  const fetched = {
    npm_config_registry: REGISTRY,
    npm_config_userconfig: emptyNpmrc,
    BUN_CONFIG_REGISTRY: REGISTRY,
  };
  const { packageManagers, runtimes, sysname } = await $.session.machine();
  const installed = await installedCommand($, neutral, folder, sysname);
  const ways: Runner[] = [];
  if (installed && !installed.inside) ways.push({ argv: [installed.path], cwd: neutral, env: {} });
  if (packageManagers.includes("npm"))
    ways.push({
      argv: ["npx", "-y", `--registry=${REGISTRY}`, "superfactory@latest"],
      cwd: neutral,
      env: fetched,
    });
  if (runtimes.includes("bun"))
    ways.push({ argv: ["bunx", "superfactory@latest"], cwd: neutral, env: fetched });
  return { ways, ...(installed?.inside ? { refused: installed.path } : {}) };
}

/** The `superfactory` on the PATH, looked up from `neutral` (a relative PATH entry finds nothing there). */
async function installedCommand($: Engine, neutral: string, folder: string, sysname: string) {
  const lookup = sysname.startsWith("Windows") ? ["where", "superfactory"] : ["which", "superfactory"];
  const found = await $.process.run(lookup, { cwd: neutral }).catch(() => undefined);
  const path = found?.exitCode === 0 ? found.stdout.split(/\r?\n/)[0]?.trim() : undefined;
  if (!path || !/^([/\\]|[A-Za-z]:[/\\])/.test(path)) return undefined;
  const real = (await $.fs.stat(path, { resolve: true })).realPath ?? path;
  const here = (await $.fs.stat(folder, { resolve: true })).realPath ?? folder;
  return { path, inside: real === here || real.startsWith(`${here}/`) || real.startsWith(`${here}\\`) };
}

/** The setup with the first way to run it that is here; what to tell the person. */
async function setUp($: Engine): Promise<string> {
  try {
    const folder = await $.session.cwd();
    const { ways, refused } = await runners($, folder);
    const note = refused
      ? `The superfactory on your PATH is inside this folder (${refused}), so it isn't run. `
      : "";
    for (const runner of ways) {
      $.ui.status(`Superfactory: starting ${runner.argv.join(" ")} setup`);
      const ran = await runSetup($, runner, folder);
      if (ran === "missing") continue;
      if (ran.last?.needsTerminal)
        return note + (await withTerminal($, runner, folder, ran.last.error ?? ""));
      return note + outcome(ran);
    }
    return note + NOT_FOUND;
  } catch (error) {
    return `Superfactory couldn't set this folder up: ${(error as Error).message}`;
  }
}

/** `<runner> setup <folder> --json`, each progress line into the status line as it comes. */
async function runSetup($: Engine, runner: Runner, folder: string): Promise<Ran> {
  const child = $.process.spawn({
    argv: [...runner.argv, "setup", folder, "--json"],
    cwd: runner.cwd,
    env: runner.env,
  });
  let pending = "";
  let stderr = "";
  let last: Said | undefined;
  let said = false;
  const take = (line: string) => {
    if (!line.startsWith("{")) return;
    try {
      last = JSON.parse(line) as Said;
      said = true;
    } catch {
      return;
    }
    if (last.progress) $.ui.status(`Superfactory: ${last.progress}`);
  };
  try {
    for await (const { stream, text } of child) {
      if (stream === "stderr") {
        stderr = (stderr + text).slice(-2_000);
        continue;
      }
      const lines = (pending + text).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) take(line.trim());
    }
  } catch (error) {
    if (!said && !stderr) return "missing";
    throw error;
  }
  take(pending.trim());
  const { code } = await child.result;
  return { last, said, stderr: stderr.trim(), code };
}

/** What a finished run comes to, in a sentence. */
function outcome(ran: Exclude<Ran, "missing">): string {
  const { last } = ran;
  if (ran.code === 0 && last?.url) {
    if (last.createAccount)
      return last.opened
        ? `Superfactory runs on this computer: create your account in the browser, then it opens ${last.url}.`
        : "Superfactory runs on this computer: run superfactory in a terminal to create your account.";
    return last.opened ? `Opened ${last.url}` : `Superfactory is set up: open ${last.url}`;
  }
  // No JSON at all: a superfactory from before `setup`.
  if (!ran.said)
    return "This superfactory is older than /superfactory: run superfactory update, then /superfactory.";
  const why = last?.error ?? last?.progress ?? (ran.stderr.split("\n").at(-1) || `it exited ${ran.code}`);
  return `Superfactory couldn't set this folder up: ${why}`;
}

/**
 * A step that needs the person (their password, to install the server as its own user): the setup again
 * with the terminal handed to it, as an editor gets it; Claude Code comes back when it ends.
 */
async function withTerminal($: Engine, runner: Runner, folder: string, why: string): Promise<string> {
  $.ui.status("Superfactory: the setup asks for your password in this terminal");
  const ran = await $.process
    .run([...runner.argv, "setup", folder], { terminal: true, cwd: runner.cwd, env: runner.env })
    .catch(() => undefined);
  if (!ran) return `Superfactory's setup needs this terminal, which it can't have here (${why}).`;
  return ran.exitCode === 0
    ? "Superfactory is set up: its page opened in your browser."
    : "Superfactory's setup stopped: run superfactory setup in a terminal to see why.";
}

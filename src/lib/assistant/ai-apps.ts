// What to paste into each AI app so it can start MATHOM's MCP server. Claude,
// Cursor and most other apps read the same JSON; Claude Code takes a command.

import type { AiApps } from "../api";
import { os, wordsFor, type Os } from "../platform";

export type AppId = "claude" | "cursor" | "claude-code" | "other";

export interface Snippet {
  /** Where it goes, in a sentence or two. */
  steps: string;
  text: string;
}

export const APPS: { id: AppId; name: string }[] = [
  { id: "claude", name: "Claude" },
  { id: "cursor", name: "Cursor" },
  { id: "claude-code", name: "Claude Code" },
  { id: "other", name: "Other apps" },
];

/** The server's entry, as apps that read JSON list it. */
function entry(apps: AiApps) {
  return {
    command: apps.command,
    args: apps.args,
    ...(Object.keys(apps.env).length ? { env: apps.env } : {}),
  };
}

/** The JSON Claude, Cursor and most other apps read, with MATHOM as its one server. */
export function config(apps: AiApps): string {
  const text = JSON.stringify({ mcpServers: { mathom: entry(apps) } }, null, 2);
  // A list of plain words fits on one line: "args": ["mcp"].
  return text.replace(/\[\s+((?:"[^"\\]*",?\s+)+)\]/g, (_, words: string) => `[${words.trim().split(/,\s+/).join(", ")}]`);
}

/**
 * A word for the terminal, quoted when it has to be. Inside single quotes
 * nothing is special, in a Unix shell or in PowerShell, so a path's
 * backslashes, spaces and dollar signs stay as they are. Only a single quote
 * needs care, and each shell writes that its own way.
 */
function quote(word: string, windows: boolean): string {
  if (/^[\w./:=@-]+$/.test(word)) return word;
  return `'${word.replaceAll("'", windows ? "''" : "'\\''")}'`;
}

/** The command that adds MATHOM to Claude Code, for every project. */
export function claudeCode(apps: AiApps, on: Os = os): string {
  const windows = on === "windows";
  const env = Object.entries(apps.env).map(([k, v]) => `-e ${quote(`${k}=${v}`, windows)} `);
  const program = [apps.command, ...apps.args].map((w) => quote(w, windows));
  return `claude mcp add mathom --scope user ${env.join("")}-- ${program.join(" ")}`;
}

/** The command line itself, for apps not listed. */
function commandLine(apps: AiApps, on: Os): string {
  const windows = on === "windows";
  const program = [apps.command, ...apps.args].map((w) => quote(w, windows)).join(" ");
  // PowerShell has no way to set a variable for one command, so it's shown apart.
  const env = Object.entries(apps.env).map(([k, v]) => (windows ? `$env:${k} = ${quote(v, true)}; ` : `${k}=${quote(v, false)} `));
  return `${env.join("")}${program}`;
}

/** What to paste for an app, and where, in the words of the system MATHOM runs on. */
export function snippet(app: AppId, apps: AiApps, on: Os = os): Snippet {
  switch (app) {
    case "claude":
      return {
        steps:
          "In Claude, open Settings, then Developer, then Edit Config. Paste this into the file it shows, or add the \"mathom\" part to the \"mcpServers\" already there. Save it and restart Claude.",
        text: config(apps),
      };
    case "cursor":
      return {
        steps:
          "Paste this into mcp.json in the .cursor folder in your home folder, or add the \"mathom\" part to the \"mcpServers\" already there. Cursor finds it without a restart.",
        text: config(apps),
      };
    case "claude-code":
      return {
        steps: `Run this in ${wordsFor(on).terminal}. It adds MATHOM to Claude Code for every project.`,
        text: claudeCode(apps, on),
      };
    case "other":
      return {
        steps:
          "Apps that speak MCP start MATHOM with this command and talk to it over standard input and output. Most take the same JSON as Claude; VS Code calls the list \"servers\".",
        text: commandLine(apps, on),
      };
  }
}

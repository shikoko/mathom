import { describe, expect, it } from "vitest";
import type { AiApps } from "../api";
import { claudeCode, config, snippet } from "./ai-apps";

const windows: AiApps = {
  on: true,
  command: "C:\\Users\\Robin Hill\\AppData\\Local\\Mathom\\mathom.exe",
  args: ["mcp"],
  env: {},
  warning: null,
  changes: false,
};
const mac: AiApps = { ...windows, command: "/Applications/Mathom.app/Contents/MacOS/mathom" };
const linux: AiApps = { ...windows, command: "/home/robin/Applications/Mathom.AppImage" };

describe("the JSON most AI apps read", () => {
  it("lists MATHOM as a server, with the path written as JSON", () => {
    const text = config(windows);
    expect(JSON.parse(text)).toEqual({ mcpServers: { mathom: { command: windows.command, args: ["mcp"] } } });
    expect(text).toContain('"C:\\\\Users\\\\Robin Hill');
    expect(text).toContain('"args": ["mcp"]');
  });

  it("names the library only when it isn't in the usual folder", () => {
    const elsewhere = { ...mac, env: { MATHOM_DATA_DIR: "/tmp/library" } };
    expect(JSON.parse(config(elsewhere)).mcpServers.mathom.env).toEqual({ MATHOM_DATA_DIR: "/tmp/library" });
  });

  it("keeps lists of words on one line and stays valid JSON", () => {
    const many = { ...mac, args: ["mcp", "--x, y", "z"] };
    expect(JSON.parse(config(many)).mcpServers.mathom.args).toEqual(many.args);
  });
});

describe("the command for Claude Code", () => {
  it("adds MATHOM for every project", () => {
    expect(claudeCode(mac, "mac")).toBe("claude mcp add mathom --scope user -- /Applications/Mathom.app/Contents/MacOS/mathom mcp");
  });

  it("keeps a Windows path as it is, in single quotes", () => {
    expect(claudeCode(windows, "windows")).toBe(
      "claude mcp add mathom --scope user -- 'C:\\Users\\Robin Hill\\AppData\\Local\\Mathom\\mathom.exe' mcp",
    );
    expect(claudeCode({ ...windows, command: "C:\\$Stuff\\Robin O'Hara\\mathom.exe" }, "windows")).toBe(
      "claude mcp add mathom --scope user -- 'C:\\$Stuff\\Robin O''Hara\\mathom.exe' mcp",
    );
  });

  it("writes a quote in a path the way a Unix shell reads it", () => {
    expect(claudeCode({ ...mac, command: "/Users/o'hara/Apps/Mathom.app/Contents/MacOS/mathom" }, "mac")).toBe(
      "claude mcp add mathom --scope user -- '/Users/o'\\''hara/Apps/Mathom.app/Contents/MacOS/mathom' mcp",
    );
  });

  it("passes the library's folder when it's not the usual one", () => {
    expect(claudeCode({ ...mac, env: { MATHOM_DATA_DIR: "/tmp/my library" } }, "mac")).toBe(
      "claude mcp add mathom --scope user -e 'MATHOM_DATA_DIR=/tmp/my library' -- /Applications/Mathom.app/Contents/MacOS/mathom mcp",
    );
  });
});

describe("snippets", () => {
  it("gives every app something to paste", () => {
    for (const app of ["claude", "cursor", "claude-code", "other"] as const) {
      const s = snippet(app, mac, "mac");
      expect(s.steps.length).toBeGreaterThan(20);
      expect(s.text).toContain("mathom");
    }
    expect(snippet("other", mac, "mac").text).toBe("/Applications/Mathom.app/Contents/MacOS/mathom mcp");
    expect(snippet("other", { ...windows, env: { MATHOM_DATA_DIR: "D:\\Library" } }, "windows").text).toBe(
      "$env:MATHOM_DATA_DIR = 'D:\\Library'; 'C:\\Users\\Robin Hill\\AppData\\Local\\Mathom\\mathom.exe' mcp",
    );
  });

  it("names the place to run a command the way each system does", () => {
    expect(snippet("claude-code", mac, "mac").steps).toContain("in Terminal.");
    expect(snippet("claude-code", windows, "windows").steps).toContain("in PowerShell.");
    expect(snippet("claude-code", linux, "linux").steps).toContain("in a terminal.");
    expect(snippet("other", linux, "linux").text).toBe("/home/robin/Applications/Mathom.AppImage mcp");
  });
});

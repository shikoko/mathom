import { describe, expect, it } from "vitest";
import { ariaShortcut, cap, fromAgent, keyName, shortcut, wordsFor } from "./platform";

describe("which system", () => {
  it("reads it off each desktop web view's user agent", () => {
    // WebView2, WKWebView and WebKitGTK.
    expect(fromAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Edg/131.0")).toBe("windows");
    expect(fromAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)")).toBe("mac");
    expect(fromAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)")).toBe("linux");
  });
});

describe("keys", () => {
  it("writes shortcuts the way each system does", () => {
    expect(shortcut(["mod", "N"], "mac")).toBe("⌘N");
    expect(shortcut(["mod", "enter"], "mac")).toBe("⌘↩");
    expect(shortcut(["mod", "N"], "windows")).toBe("Ctrl+N");
    expect(shortcut(["mod", "enter"], "linux")).toBe("Ctrl+Enter");
  });

  it("prints the keys as they're labelled", () => {
    expect(cap("shift", "mac")).toBe("⇧");
    expect(cap("delete", "mac")).toBe("⌫");
    expect(cap("delete", "windows")).toBe("Del");
    expect(cap("pageup", "linux")).toBe("PgUp");
    expect(cap("n", "mac")).toBe("N");
  });

  it("names them in a sentence", () => {
    expect(keyName("mod", "mac")).toBe("Command");
    expect(keyName("alt", "mac")).toBe("Option");
    expect(keyName("mod", "windows")).toBe("Ctrl");
    expect(keyName("enter", "linux")).toBe("Enter");
  });

  it("tells assistive tech the keys the browser sees", () => {
    expect(ariaShortcut(["mod", "K"], "mac")).toBe("Meta+K");
    expect(ariaShortcut(["mod", "K"], "windows")).toBe("Control+K");
    expect(ariaShortcut(["delete"], "mac")).toBe("Backspace");
    expect(ariaShortcut(["esc"], "linux")).toBe("Escape");
  });
});

describe("words", () => {
  it("names where each system keeps API keys", () => {
    expect(wordsFor("mac").keyStore).toBe("your Mac's keychain");
    expect(wordsFor("windows").keyStore).toBe("Windows Credential Manager");
    expect(wordsFor("linux").keyStore).toBe("your desktop's keyring");
  });

  it("calls the computer what its owner would", () => {
    expect(wordsFor("mac").computer).toBe("Mac");
    expect(wordsFor("windows").computer).toBe("PC");
  });

  it("names the vault's device unlock only where MATHOM can use one", () => {
    expect(wordsFor("windows").deviceUnlock).toBe("Windows Hello");
    expect(wordsFor("mac").deviceUnlock).toBeNull();
    expect(wordsFor("linux").deviceUnlock).toBeNull();
  });

  it("closes MATHOM the way each system says it", () => {
    expect(wordsFor("windows").quit).toBe("close MATHOM");
    expect(wordsFor("mac").quit).toBe("quit MATHOM");
  });
});

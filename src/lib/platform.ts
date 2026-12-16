/**
 * The system MATHOM is running on, and every word that depends on it: what
 * the keys are called, where API keys are kept, what quitting is called.
 * Copy that differs between Windows, macOS and Linux takes its words from
 * here, so the whole app says them the same way on each.
 *
 * The Rust side's messages take theirs from `src-tauri/src/platform.rs`,
 * which a test there keeps in step with this file.
 *
 * In the browser preview it follows the browser's system, and `?os=mac`,
 * `?os=windows` or `?os=linux` before the `#` shows another.
 */
export type Os = "mac" | "windows" | "linux";

function detect(): Os {
  if (typeof window === "undefined") return "linux";
  if (!("__TAURI_INTERNALS__" in window)) {
    const asked = new URLSearchParams(location.search).get("os");
    if (asked === "mac" || asked === "windows" || asked === "linux") return asked;
  }
  return fromAgent(navigator.userAgent);
}

/** The system a web view's user agent names: WebView2, WKWebView or WebKitGTK. */
export function fromAgent(agent: string): Os {
  if (agent.includes("Windows")) return "windows";
  if (agent.includes("Macintosh") || agent.includes("Mac OS X")) return "mac";
  return "linux";
}

export const os: Os = detect();

/** Keys the app's shortcuts use, by what they do on every system. */
export type Key = "mod" | "shift" | "alt" | "enter" | "delete" | "esc" | "pageup" | "pagedown";

/** What's printed on each key, for a `<kbd>`. A Mac's keys and menus use symbols. */
const CAPS: Record<"mac" | "pc", Record<Key, string>> = {
  mac: { mod: "⌘", shift: "⇧", alt: "⌥", enter: "↩", delete: "⌫", esc: "esc", pageup: "fn↑", pagedown: "fn↓" },
  pc: { mod: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter", delete: "Del", esc: "Esc", pageup: "PgUp", pagedown: "PgDn" },
};

/** What each key is called in a sentence. */
const NAMES: Record<"mac" | "pc", Record<Key, string>> = {
  mac: {
    mod: "Command",
    shift: "Shift",
    alt: "Option",
    enter: "Return",
    delete: "Delete",
    esc: "Esc",
    pageup: "Fn-Up Arrow",
    pagedown: "Fn-Down Arrow",
  },
  pc: {
    mod: "Ctrl",
    shift: "Shift",
    alt: "Alt",
    enter: "Enter",
    delete: "Delete",
    esc: "Esc",
    pageup: "Page Up",
    pagedown: "Page Down",
  },
};

/** How `aria-keyshortcuts` names each key. A Mac's delete key is Backspace to the browser. */
const ARIA: Record<"mac" | "pc", Record<Key, string>> = {
  mac: { mod: "Meta", shift: "Shift", alt: "Alt", enter: "Enter", delete: "Backspace", esc: "Escape", pageup: "PageUp", pagedown: "PageDown" },
  pc: { mod: "Control", shift: "Shift", alt: "Alt", enter: "Enter", delete: "Delete", esc: "Escape", pageup: "PageUp", pagedown: "PageDown" },
};

const family = (on: Os) => (on === "mac" ? "mac" : "pc");

const isKey = (key: string): key is Key => key in CAPS.pc;

/** What's printed on a key: "⌘" or "Ctrl", "↩" or "Enter". A letter is itself, in capitals. */
export function cap(key: Key | string, on: Os = os): string {
  return isKey(key) ? CAPS[family(on)][key] : key.toUpperCase();
}

/** What a key is called in a sentence: "Command" or "Ctrl", "Return" or "Enter". */
export function keyName(key: Key | string, on: Os = os): string {
  return isKey(key) ? NAMES[family(on)][key] : key.toUpperCase();
}

/** A shortcut as the system writes it in a tooltip: "⌘N" on a Mac, "Ctrl+N" elsewhere. */
export function shortcut(keys: (Key | string)[], on: Os = os): string {
  return keys.map((k) => cap(k, on)).join(on === "mac" ? "" : "+");
}

/** A shortcut for `aria-keyshortcuts`: "Meta+N" on a Mac, "Control+N" elsewhere. */
export function ariaShortcut(keys: (Key | string)[], on: Os = os): string {
  return keys.map((k) => (isKey(k) ? ARIA[family(on)][k] : k.toUpperCase())).join("+");
}

/**
 * Whether the shortcut key is held: ⌘ on a Mac, Ctrl elsewhere. The other
 * one counts too, since it does nothing else in MATHOM and a hand used to
 * another system reaches for it.
 */
export function modHeld(event: KeyboardEvent | MouseEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

/** Words for things that are named differently on each system. */
export interface Words {
  /** Where API keys are kept, after "in": "Windows Credential Manager". */
  keyStore: string;
  /** Closing MATHOM for good, after "when you": "quit MATHOM", "close MATHOM". */
  quit: string;
  /** This computer in a word, where "this computer" won't fit: "Mac", "PC". */
  computer: string;
  /**
   * The system's own way to open the vault with a face, a fingerprint or a
   * PIN, where MATHOM can use it: "Windows Hello". Null where the vault only
   * opens with its passphrase (Touch ID needs a signed Mac app).
   */
  deviceUnlock: string | null;
  /** Whether the system lets MATHOM keep its window out of screenshots and screen sharing. */
  hidesFromScreenshots: boolean;
  /** The system's own settings, after "in": "Windows Settings", "System Settings". */
  systemSettings: string;
  /** Where the system lets an app show notifications, after "in": "System Settings › Notifications". */
  notificationSettings: string;
  /** Where an app that runs without a window keeps its icon, after "in": "the menu bar", "the system tray". */
  tray: string;
  /** Starting a session on the computer, after "when you": "log in", "sign in". */
  signIn: string;
  /**
   * Where to type a command, after "in": "Terminal", "PowerShell". Commands
   * shown on Windows are written for PowerShell.
   */
  terminal: string;
  /** The system's file browser, after "Show in": "Finder", "File Explorer". */
  fileManager: string;
}

const WORDS: Record<Os, Words> = {
  mac: {
    keyStore: "your Mac's keychain",
    quit: "quit MATHOM",
    computer: "Mac",
    deviceUnlock: null,
    hidesFromScreenshots: true,
    systemSettings: "System Settings",
    notificationSettings: "System Settings › Notifications",
    tray: "the menu bar",
    signIn: "log in",
    terminal: "Terminal",
    fileManager: "Finder",
  },
  windows: {
    keyStore: "Windows Credential Manager",
    quit: "close MATHOM",
    computer: "PC",
    deviceUnlock: "Windows Hello",
    hidesFromScreenshots: true,
    systemSettings: "Windows Settings",
    notificationSettings: "Settings › System › Notifications",
    tray: "the system tray",
    signIn: "sign in",
    terminal: "PowerShell",
    fileManager: "File Explorer",
  },
  linux: {
    keyStore: "your desktop's keyring",
    quit: "quit MATHOM",
    computer: "PC",
    deviceUnlock: null,
    hidesFromScreenshots: false,
    systemSettings: "your desktop's settings",
    notificationSettings: "your desktop's notification settings",
    tray: "the system tray",
    signIn: "log in",
    terminal: "a terminal",
    fileManager: "the file manager",
  },
};

/** The words for a system; this one's unless another is asked for. */
export function wordsFor(on: Os = os): Words {
  return WORDS[on];
}

export const words: Words = wordsFor();

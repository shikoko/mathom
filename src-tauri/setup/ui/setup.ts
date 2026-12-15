// MATHOM's setup window, for Windows. Install (just for you, in the usual
// folder), or Custom install: for whom, and where. Then the cursor writes the
// name as MATHOM installs, and it's ready to open. Started by the updater, it's
// the progress of the update; as the uninstall window, Uninstall, keeping the
// library unless asked to delete it. Drawn again from `state` whenever it
// changes.
//
// It only runs on Windows, so its words are Windows' own: the Start menu,
// Explorer, an administrator.
import "@fontsource-variable/google-sans";
import "@fontsource-variable/jetbrains-mono";
import "../../../src/themes.css";
import "../../../src/app.css";
import "./setup.css";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { COLUMNS, wordmark } from "./led";

interface Installed {
  folder: string;
  version: string | null;
  everyone: boolean;
}

interface Library {
  folder: string;
  /** Its size on disk, in bytes. */
  size: number;
}

interface Info {
  version: string;
  justMeFolder: string;
  everyoneFolder: string;
  canInstallForEveryone: boolean;
  installed: Installed | null;
  update: boolean;
  uninstall: boolean;
  /** The library of the person running the setup, if there is one. */
  library: Library | null;
  size: number;
}

interface FolderCheck {
  ok: boolean;
  problem: string | null;
}

type Step = "loading" | "welcome" | "custom" | "working" | "ready" | "failed" | "uninstall" | "uninstalled";

const OK: FolderCheck = { ok: true, problem: null };

const state = {
  step: "loading" as Step,
  info: null as Info | null,
  /** For everyone on the PC, rather than just you. */
  everyone: false,
  /** The folder for each, as chosen. */
  folders: { justMe: "", everyone: "" },
  check: OK,
  /** Why Install can't go ahead yet (MATHOM is open). */
  notice: null as string | null,
  error: null as string | null,
  /** Where Try again goes back to. */
  back: "welcome" as Step,
  percent: 0,
  shortcut: true,
  /** Uninstalling: the library goes too. */
  removeLibrary: false,
};

const root = document.getElementById("setup") as HTMLElement;
const appWindow = getCurrentWindow();

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const folder = () => (state.everyone ? state.folders.everyone : state.folders.justMe);
const path = (text: string) => `<span class="path" title="${escape(text)}">${escape(text)}</span>`;

const WARNING = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5L15 14H1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6v3.6M8 11.6v.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;

/** 1.2 GB, 340 MB, 12 KB. */
function bytes(size: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let value = size;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** Which kind of install this is, in words. */
function heading(): { button: string; tag: string; doing: string; done: string } {
  const info = state.info;
  const installed = info?.installed;
  if (info?.update) {
    return { button: "Update", tag: "", doing: "Updating", done: "MATHOM is up to date" };
  }
  if (installed?.version && info && installed.version !== info.version && info.version !== "dev") {
    return {
      button: "Update",
      tag: `Version ${escape(installed.version)} is installed. This updates it to ${escape(info.version)}.`,
      doing: "Updating",
      done: "MATHOM is up to date",
    };
  }
  if (installed) {
    return { button: "Reinstall", tag: "It's installed already: this installs it again.", doing: "Installing", done: "MATHOM is ready" };
  }
  return { button: "Install", tag: "Never wonder where you put it.", doing: "Installing", done: "MATHOM is ready" };
}

/** Why Install has to wait, or what's wrong with the folder; or nothing. */
function problem(): string | null {
  if (state.notice) return state.notice;
  if (state.check.problem === "admin") return "Only an administrator can install there. Choose another folder, or install for everyone.";
  if (!state.check.ok) return state.check.problem ?? "MATHOM can't be installed there.";
  return null;
}

/** The problem as a line, with `extra` after it (a way out). */
function warning(extra = ""): string {
  const text = problem();
  return text ? `<div class="warning">${WARNING}<span>${escape(text)}</span>${extra}</div>` : "";
}

const canInstall = () => state.check.ok;

/** The version, top left, in the app's mono labels. */
function version(): string {
  const v = state.info?.version;
  return v && v !== "dev" ? `<div class="version label">Setup ${escape(v)}</div>` : `<div class="version label">Setup</div>`;
}

function welcome(): string {
  const { button, tag } = heading();
  const installed = state.info?.installed;
  const where = installed
    ? `<span class="label">${installed.everyone ? "For everyone" : "Just for you"}</span>${path(installed.folder)}`
    : problem()
      ? warning(state.notice ? "" : `<button class="link" id="custom">Custom install</button>`)
      : `<span class="label">Just for you</span>${path(state.folders.justMe)}<button class="link" id="custom">Custom install</button>`;
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark()}
      <p class="lede">${tag}</p>
      <button class="btn primary wide" id="install" ${canInstall() ? "" : "disabled"}>${button}</button>
    </div>
    <footer>${where}</footer>`;
}

function choice(everyone: boolean, title: string, text: string): string {
  const on = state.everyone === everyone;
  return `<label class="choice${on ? " on" : ""}">
    <input type="radio" name="for" value="${everyone ? "everyone" : "me"}" ${on ? "checked" : ""} />
    <span class="dot" aria-hidden="true"></span>
    <span class="choice-title">${title}</span>
    <span class="choice-text">${text}</span>
  </label>`;
}

function custom(): string {
  const everyone = state.info?.canInstallForEveryone !== false;
  return `
    <div class="custom" data-tauri-drag-region>
      <h1>Custom install</h1>
      <section>
        <h3 class="label">Install for</h3>
        <div class="choices" role="radiogroup" aria-label="Install for">
          ${choice(false, "Just me", "No administrator needed, and updates install quietly.")}
          ${everyone ? choice(true, "Everyone on this PC", "Windows asks for an administrator, now and for each update.") : ""}
        </div>
      </section>
      <section>
        <h3 class="label">Folder</h3>
        <div class="folder">
          ${path(folder())}
          <button class="btn" id="change">Change</button>
        </div>
        <div class="folder-note">${warning()}</div>
      </section>
      <div class="custom-buttons">
        <button class="btn" id="back">Back</button>
        <span class="spacer"></span>
        <button class="btn primary" id="install" ${canInstall() ? "" : "disabled"}>Install</button>
      </div>
    </div>`;
}

/** Installing, updating or uninstalling: the cursor writes the name, or takes it away. */
function working(): string {
  const uninstalling = state.info?.uninstall;
  const { doing } = heading();
  const asks = state.everyone || state.info?.installed?.everyone;
  const tag = asks
    ? "Windows asks for an administrator's permission first."
    : state.info?.update
      ? "MATHOM opens again in a moment."
      : "This takes a few seconds.";
  const share = state.percent / 100;
  const written = (uninstalling ? 1 - share : share) * COLUMNS;
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark({ written, blink: false })}
      <p class="progress label" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(state.percent)}">
        <span>${uninstalling ? "Uninstalling" : doing}</span><span class="percent">${Math.round(state.percent)}%</span>
      </p>
      <p class="lede quiet">${tag}</p>
    </div>`;
}

function ready(): string {
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark()}
      <h1>${heading().done}</h1>
      <p class="lede">You'll find it in the Start menu.</p>
      <div class="act">
        <button class="btn primary wide" id="open">Open MATHOM</button>
        <label class="check">
          <input type="checkbox" id="shortcut" ${state.shortcut ? "checked" : ""} />
          <span class="box" aria-hidden="true"></span>
          <span>Add a shortcut to the desktop</span>
        </label>
      </div>
    </div>`;
}

function failed(): string {
  const info = state.info;
  const title = info?.uninstall ? "MATHOM couldn't be uninstalled" : info?.update ? "MATHOM couldn't be updated" : "MATHOM couldn't be installed";
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark({ error: true })}
      <h1>${title}</h1>
      <p class="lede error">${escape(state.error ?? "Something went wrong.")}</p>
      <div class="act">
        <button class="btn primary wide" id="again">Try again</button>
        ${info?.update ? `<button class="link" id="open-old">Open MATHOM as it is</button>` : ""}
      </div>
    </div>`;
}

function uninstallView(): string {
  const installed = state.info?.installed;
  const library = state.info?.library;
  const tag = installed
    ? `Version ${escape(installed.version ?? "unknown")}, installed ${installed.everyone ? "for everyone" : "just for you"}.`
    : "";
  const footer = state.notice
    ? warning()
    : library
      ? `<span class="label">Your library</span>${path(library.folder)}<span class="size">${bytes(library.size)}</span><button class="link" id="show-library">Show in Explorer</button>`
      : "";
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark()}
      <h1>Uninstall MATHOM</h1>
      <p class="lede">${tag}</p>
      <div class="act">
        <button class="btn primary wide${state.removeLibrary ? " destroy" : ""}" id="uninstall">${state.removeLibrary ? "Uninstall and delete" : "Uninstall"}</button>
        ${
          library
            ? `<label class="check${state.removeLibrary ? " danger" : ""}">
                <input type="checkbox" id="remove-library" ${state.removeLibrary ? "checked" : ""} />
                <span class="box" aria-hidden="true"></span>
                <span>Also delete your library</span>
              </label>
              <p class="caution${state.removeLibrary ? " on" : ""}">${
                state.removeLibrary
                  ? "Everything you've added goes for good: your things, their photos and receipts, the vault and saved keys."
                  : "Your library stays, for if you install MATHOM again."
              }</p>`
            : ""
        }
      </div>
    </div>
    ${footer ? `<footer>${footer}</footer>` : ""}`;
}

function uninstalled(): string {
  const library = state.info?.library;
  const tag = state.removeLibrary
    ? "Your library went with it."
    : library
      ? "Your library is kept, for if you install it again."
      : "";
  return `
    <div class="stack" data-tauri-drag-region>
      ${wordmark({ written: 0 })}
      <h1>MATHOM is uninstalled</h1>
      <p class="lede">${tag}</p>
      <div class="act"><button class="btn primary wide" id="close-done">Close</button></div>
    </div>
    ${library && !state.removeLibrary ? `<footer><span class="label">Your library</span>${path(library.folder)}<button class="link" id="show-library">Show in Explorer</button></footer>` : ""}`;
}

const STEPS: Record<Step, () => string> = { loading: () => "", welcome, custom, working, ready, failed, uninstall: uninstallView, uninstalled };

function render() {
  const focused = document.activeElement?.id;
  const busy = state.step === "working";
  root.dataset.step = state.step;
  root.innerHTML = `
    <div class="drag" data-tauri-drag-region></div>
    ${state.step === "custom" ? "" : version()}
    <div class="caption">
      <button id="minimize" aria-label="Minimise" title="Minimise"><svg viewBox="0 0 10 10"><path d="M0 5.5h10"/></svg></button>
      <button id="close" class="close" aria-label="Close" title="Close" ${busy ? "disabled" : ""}><svg viewBox="0 0 10 10"><path d="M.5.5l9 9m0-9-9 9"/></svg></button>
    </div>
    ${STEPS[state.step]()}`;
  if (focused) document.getElementById(focused)?.focus();
}

function set(changes: Partial<typeof state>) {
  Object.assign(state, changes);
  render();
}

async function checkFolder() {
  const check = await invoke<FolderCheck>("check_folder", { folder: folder(), everyone: state.everyone }).catch(() => OK);
  set({ check });
}

/** The name fills towards 92% at about the pace the installer takes, then the rest when it's done. */
function pace(size: number, waitForWindows: boolean): () => void {
  const expected = 2500 + (size / 8_000_000) * 1000 + (waitForWindows ? 4000 : 0);
  const started = performance.now();
  const timer = setInterval(() => {
    const elapsed = performance.now() - started;
    set({ percent: 92 * (1 - Math.exp((-3 * elapsed) / expected)) });
  }, 80);
  return () => clearInterval(timer);
}

/** Run `job` with the progress, then go on to `after`. */
async function withProgress(job: () => Promise<unknown>, after: () => void) {
  const from = state.step;
  set({ step: "working", notice: null, percent: 0 });
  const stop = pace(state.info?.size ?? 0, state.everyone || Boolean(state.info?.installed?.everyone));
  try {
    await job();
    stop();
    set({ percent: 100 });
    setTimeout(after, 450);
  } catch (e) {
    stop();
    set({ step: "failed", error: String(e), percent: 0, back: from });
  }
}

async function install() {
  if (!canInstall()) return;
  if (await invoke<boolean>("running").catch(() => false)) {
    set({ notice: "MATHOM is running: close it, or quit it from its icon in the system tray, then click Install again." });
    return;
  }
  const where = folder();
  await withProgress(
    () => invoke("install", { folder: where, everyone: state.everyone }),
    () => set({ step: "ready" }),
  );
}

async function uninstall() {
  if (await invoke<boolean>("running").catch(() => false)) {
    set({ notice: "MATHOM is running: close it, or quit it from its icon in the system tray, then click Uninstall again." });
    return;
  }
  await withProgress(
    () => invoke("uninstall", { removeLibrary: state.removeLibrary }),
    () => set({ step: "uninstalled" }),
  );
}

/** Started by the updater: update, and the setup closes when it's done. */
function update() {
  void withProgress(
    () => invoke("update"),
    () => {},
  );
}

async function finish(open: boolean) {
  const where = state.info?.installed && !state.info.update ? state.info.installed.folder : folder();
  try {
    if (open) await invoke("open", { folder: where, shortcut: state.shortcut });
    else if (state.shortcut) await invoke("add_shortcut", { folder: where });
  } catch (e) {
    set({ step: "failed", error: String(e) });
    return;
  }
  await appWindow.close();
}

root.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest("button");
  if (!target) return;
  switch (target.id) {
    case "minimize":
      void appWindow.minimize();
      break;
    case "close":
      if (state.step === "ready") void finish(false);
      else void appWindow.close();
      break;
    case "install":
      void install();
      break;
    case "custom":
      set({ step: "custom", notice: null });
      break;
    case "back":
      // Back to the usual install: just for you, in the usual folder.
      set({ step: "welcome", everyone: false, notice: null, folders: { ...state.folders, justMe: state.info?.justMeFolder ?? state.folders.justMe } });
      void checkFolder();
      break;
    case "change":
      void invoke<string | null>("choose_folder", { current: folder() }).then((chosen) => {
        if (!chosen) return;
        state.folders = state.everyone ? { ...state.folders, everyone: chosen } : { ...state.folders, justMe: chosen };
        void checkFolder();
      });
      break;
    case "open":
      void finish(true);
      break;
    case "uninstall":
      void uninstall();
      break;
    case "show-library":
      if (state.info?.library) void invoke("show_folder", { folder: state.info.library.folder });
      break;
    case "close-done":
      void appWindow.close();
      break;
    case "open-old":
      void invoke("open", { folder: state.info?.installed?.folder ?? folder(), shortcut: false }).then(() => appWindow.close());
      break;
    case "again":
      if (state.info?.update) update();
      else if (state.info?.uninstall) set({ step: "uninstall", error: null, notice: null });
      else set({ step: state.back, error: null, notice: null });
      break;
  }
});

root.addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  if (input.id === "shortcut") set({ shortcut: input.checked });
  if (input.id === "remove-library") set({ removeLibrary: input.checked });
  if (input.name === "for") {
    set({ everyone: input.value === "everyone", notice: null });
    void checkFolder();
  }
});

// Right-clicking shows nothing: it's a setup, not a web page.
window.addEventListener("contextmenu", (event) => event.preventDefault());

invoke<Info>("info")
  .then(async (info) => {
    state.info = info;
    state.everyone = Boolean(info.installed?.everyone);
    state.folders = {
      justMe: info.installed && !info.installed.everyone ? info.installed.folder : info.justMeFolder,
      everyone: info.installed?.everyone ? info.installed.folder : info.everyoneFolder,
    };
    if (info.update) {
      update();
      return;
    }
    if (info.uninstall) {
      set({ step: "uninstall" });
      return;
    }
    await checkFolder();
    set({ step: "welcome" });
  })
  .catch((e) => set({ step: "failed", error: String(e) }));

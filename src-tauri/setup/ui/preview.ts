// Answers for the setup program, so the window can be seen in a browser
// (pnpm setup:preview). The address says what to show:
//   ?as=install    a first install (the default)
//   ?as=upgrade    an older version is installed
//   ?as=update     started by the updater
//   ?as=uninstall  the uninstall window
// and, with any of them: &running (MATHOM is open), &fail (the installer
// fails), &hold (it never finishes, to look at the progress), &admin (the
// folder needs an administrator).
const params = new URLSearchParams(location.search);
const as = params.get("as") ?? "install";

const JUST_ME = "C:\\Users\\Sam\\AppData\\Local\\Mathom";
const EVERYONE = "C:\\Program Files\\Mathom";
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
  info: () => ({
    version: "0.2.0",
    justMeFolder: JUST_ME,
    everyoneFolder: EVERYONE,
    canInstallForEveryone: true,
    installed:
      as === "install"
        ? null
        : { folder: JUST_ME, version: as === "upgrade" ? "0.1.0" : "0.2.0", everyone: false },
    update: as === "update",
    uninstall: as === "uninstall",
    library: { folder: "C:\\Users\\Sam\\AppData\\Roaming\\io.github.shikoko.mathom", size: 1_240_000_000 },
    size: 14_000_000,
  }),
  check_folder: (args) =>
    params.has("admin") && !args.everyone ? { ok: false, problem: "admin" } : { ok: true, problem: null },
  choose_folder: () => "D:\\Apps\\Mathom",
  running: () => params.has("running"),
  install: async () => {
    if (params.has("hold")) await new Promise(() => {});
    await wait(2600);
    if (params.has("fail")) throw "The installer stopped with an error (code 2).";
  },
  update: async () => {
    if (params.has("hold")) await new Promise(() => {});
    await wait(2600);
  },
  uninstall: async () => {
    if (params.has("hold")) await new Promise(() => {});
    await wait(2200);
    if (params.has("fail")) throw "The uninstaller hasn't finished. Is MATHOM still open?";
  },
  open: () => {},
  add_shortcut: () => {},
  show_folder: () => {},
};

export async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const answer = answers[command];
  if (!answer) throw `No preview answer for ${command}`;
  return (await answer(args)) as T;
}

export function getCurrentWindow() {
  return { minimize: async () => {}, close: async () => {} };
}

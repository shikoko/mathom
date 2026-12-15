// AI apps in the preview: off, with the path an installed copy would have.

import { os } from "../../platform";
import type { AiApps } from "../types";

export const aiApps: AiApps = {
  on: false,
  command: {
    mac: "/Applications/Mathom.app/Contents/MacOS/mathom",
    windows: "C:\\Users\\you\\AppData\\Local\\Mathom\\mathom.exe",
    linux: "/home/you/Applications/Mathom.AppImage",
  }[os],
  args: ["mcp"],
  env: {},
  warning: null,
};

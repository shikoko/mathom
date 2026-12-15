// Renders social-preview.html into social-preview.png (1280x640), the
// repository's share picture. It's uploaded by hand on GitHub, in Settings,
// General, Social preview. After `pnpm install`, from the repository:
//
//     node docs/images/social-preview.mjs
//
// It stops if the fonts or the room didn't load, so the picture never goes
// out in fallback fonts or without its room.
import { chromium } from "@playwright/test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const FONTS = [
  ["Google Sans", "600"],
  ["JetBrains Mono", "400"],
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.goto(pathToFileURL(join(here, "social-preview.html")).href, { waitUntil: "load" });
  const missing = await page.evaluate(async (fonts) => {
    await document.fonts.ready;
    return fonts.filter(([family, weight]) => !document.fonts.check(`${weight} 16px "${family}"`)).map(([family]) => family);
  }, FONTS);
  if (missing.length) throw new Error(`${missing.join(", ")} didn't load. Run pnpm install first.`);
  if (!(await page.evaluate(() => document.querySelector("img.room").naturalWidth))) {
    throw new Error("social-preview-room.webp didn't load.");
  }
  await page.screenshot({ path: join(here, "social-preview.png") });
  console.log("social-preview.png 1280x640");
} finally {
  await browser.close();
}

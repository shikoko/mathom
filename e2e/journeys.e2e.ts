// The journeys people make most, end to end in the browser preview: adding a
// thing and finding it again, changing the plan of the house, the vault, a
// theme of their own and a renewal. Each starts from the sample home, which the preview
// keeps in memory, so they can't affect each other.
//
// They check what someone would see, not how it's drawn, so a change that
// moves things around on screen doesn't break them; one that breaks a
// journey does.

import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 840 } });

type Box = { id: string; x: number; y: number; w: number; h: number };

const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const holds = (b: Box, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

async function boxes(page: Page, selector: string, attribute: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll(
    (els, attr) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute(attr)!, x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    attribute,
  );
}

/** A room on the plan in the editor, found by the name drawn on it. */
async function room(page: Page, name: string): Promise<Box> {
  const label = await page.getByRole("region", { name: "House" }).getByText(name, { exact: true }).boundingBox();
  expect(label, `${name} on the plan`).not.toBeNull();
  const at = { x: label!.x + label!.width / 2, y: label!.y + label!.height / 2 };
  const found = (await boxes(page, "[data-room]", "data-room")).filter((b) => holds(b, at));
  // A zone's name sits on its room too: the smallest box holding it is the one named.
  found.sort((a, b) => a.w * a.h - b.w * b.h);
  expect(found.length, `a room under ${name}'s name`).toBeGreaterThan(0);
  return found[0];
}

/** The furniture standing in a room, as fractions of the room's box. */
async function furnitureIn(page: Page, area: Box) {
  const pins = (await boxes(page, "[data-pin]", "data-pin")).filter((p) => holds(area, middle(p)));
  return Object.fromEntries(pins.map((p) => [p.id, { x: (middle(p).x - area.x) / area.w, y: (middle(p).y - area.y) / area.h }]));
}

async function editPlan(page: Page) {
  await page.getByRole("button", { name: "Edit plan" }).click();
  await expect(page.getByRole("button", { name: "Add room" })).toBeVisible();
  // The house lies down flat before it can be edited.
  await page.waitForTimeout(800);
}

async function done(page: Page) {
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit plan" })).toBeVisible();
}

async function search(page: Page, words: string): Promise<Locator> {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Search" }).click();
  const box = page.getByRole("searchbox", { name: "Search things and places" });
  await box.fill(words);
  return page.getByRole("region", { name: "Search" });
}

test("a new thing can be put in a room and found again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByLabel("Name").fill("Tide clock");
  const where = page.getByRole("region", { name: "Where it is" });
  await where.getByRole("button", { name: /Office$/ }).click();
  await page.getByRole("group", { name: "Spots in Office" }).getByRole("button", { name: "Desk", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { name: "Tide clock", level: 1 })).toBeVisible();
  const spot = page.getByRole("region", { name: "Where it is" }).getByRole("listitem");
  await expect(spot).toHaveText(["Room Office", "Furniture Desk"]);

  const results = await search(page, "tide");
  await expect(results.getByText("1 result", { exact: false })).toBeVisible();
  await results.getByRole("link", { name: /^Tide clock/ }).click();
  await expect(page.getByRole("heading", { name: "Tide clock", level: 1 })).toBeVisible();
});

test("a room moved on the plan takes its furniture with it, and stays moved", async ({ page }) => {
  await page.goto("/");
  await editPlan(page);
  const office = await room(page, "Office");
  const bathroom = await room(page, "Bathroom");
  const furniture = await furnitureIn(page, office);
  expect(Object.keys(furniture).length).toBeGreaterThan(0);
  // The office is under the bathroom; it goes to the right of it.
  expect(Math.abs(office.x - bathroom.x)).toBeLessThan(2);

  const from = { x: office.x + office.w * 0.3, y: office.y + office.h * 0.3 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + bathroom.w + 20, from.y, { steps: 12 });
  await page.mouse.up();

  const check = async () => {
    const moved = await room(page, "Office");
    const beside = await room(page, "Bathroom");
    expect(moved.x).toBeGreaterThanOrEqual(beside.x + beside.w - 1);
    const now = await furnitureIn(page, moved);
    expect(Object.keys(now).sort()).toEqual(Object.keys(furniture).sort());
    for (const [id, at] of Object.entries(furniture)) {
      expect(now[id].x).toBeCloseTo(at.x, 1);
      expect(now[id].y).toBeCloseTo(at.y, 1);
    }
  };
  await expect(check).toPass({ timeout: 5000 });

  await done(page);
  await editPlan(page);
  await expect(check).toPass({ timeout: 5000 });
});

test("a new room and a zone in it show up in the house and in places", async ({ page }) => {
  await page.goto("/");
  await editPlan(page);
  await page.getByRole("button", { name: "Add room" }).click();
  await page.getByRole("textbox", { name: "Name of the new room" }).fill("Pantry");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Room name" })).toHaveValue("Pantry");

  // The editor's tools are in a rail down the plan's side.
  await page.getByRole("toolbar", { name: "Plan tools" }).getByRole("button", { name: "Add a zone to Pantry" }).click();
  const zoneName = page.getByRole("textbox", { name: /name/i });
  await expect(zoneName).toBeFocused();
  await zoneName.fill("Spice shelf");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "House" }).getByText("Spice shelf", { exact: true })).toBeVisible();
  await done(page);

  await expect(page.getByRole("region", { name: "House" }).getByRole("button", { name: /Pantry$/ })).toBeVisible();
  await page.getByRole("link", { name: "All places" }).click();
  const plan = page.getByRole("group", { name: "Rooms on the plan" });
  await expect(plan.getByRole("button", { name: "Pantry" })).toBeVisible();
  // Zones are named on the plan in capitals.
  await expect(plan.getByText(/^spice shelf$/i)).toBeVisible();
});

test("a thing moved into the vault leaves search and opens with the passphrase", async ({ page }) => {
  const passphrase = "copper kettle stairs";
  await page.goto("/#/vault");
  await page.getByLabel("Passphrase", { exact: true }).fill(passphrase);
  await page.getByLabel("Passphrase again").fill(passphrase);
  await page.getByRole("button", { name: "Create the vault" }).click();
  await page.getByRole("checkbox", { name: "I've saved it somewhere safe" }).check();
  await page.getByRole("button", { name: "Open the vault" }).click();
  await expect(page.getByRole("heading", { name: "Vault", level: 1 })).toBeVisible();

  const results = await search(page, "laptop");
  await results.getByRole("link", { name: /^Laptop/ }).click();
  await page.getByRole("button", { name: "Move to vault" }).click();
  await page.getByRole("alert").getByRole("button", { name: "Move to vault" }).click();
  // Leaving the vault locked it, so it asks again.
  await page.getByLabel("Passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("In the vault", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Laptop", level: 1 })).toBeVisible();

  const after = await search(page, "laptop");
  await expect(after.getByRole("link", { name: /^Laptop/ })).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: /^Vault/ }).click();
  await page.getByLabel("Passphrase").fill("not the passphrase");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("doesn't open the vault");
  await page.getByLabel("Passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("main").getByText("Laptop").first()).toBeVisible();
});

test("a theme made from Paper is used straight away and kept", async ({ page }) => {
  await page.goto("/#/theme/new");
  await page.getByRole("textbox", { name: "Theme name" }).fill("Harbour");
  await page.getByRole("button", { name: "Paper", exact: true }).click();
  await page.getByRole("button", { name: "Save theme" }).click();

  const html = page.locator("html");
  // The theme's background, as the page works it out.
  const light = async () => {
    const bg = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.background = "var(--bg)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    expect(r + g + b, bg).toBeGreaterThan(600);
  };
  await expect(page.getByText("Harbour", { exact: true }).first()).toBeVisible();
  await expect(light).toPass({ timeout: 5000 });
  const theme = await html.getAttribute("data-theme");

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", theme!);
  await expect(light).toPass({ timeout: 5000 });
});

test("a renewal added on the board with its policy needs you, and moves on to its next date once it's renewed", async ({ page }) => {
  await page.goto("/#/renewals");
  const dock = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Renewals/ });
  const before = Number((await dock.textContent())?.replace(/\D/g, "") || 0);

  await page.getByRole("button", { name: "Add", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add a renewal" });
  await form.getByRole("button", { name: "Insurance", exact: true }).click();
  await form.getByRole("button", { name: "Travel insurance" }).click();
  const soon = new Date();
  soon.setDate(soon.getDate() + 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  await form.getByLabel("Date").fill(day(soon));
  await form.getByLabel("Its paper or card is kept in").selectOption({ label: "Office › Desk" });
  const chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Pick files" }).click();
  // Paths are from the repository's root, where the tests run.
  await (await chooser).setFiles("e2e/files/Travel policy.pdf");
  await form.getByRole("button", { name: "Add", exact: true }).click();

  // It opens beside the board, inside its reminder window.
  const panel = page.getByRole("complementary", { name: "Travel insurance" });
  await expect(panel.getByText("Renews in 10 days")).toBeVisible();
  await expect(panel.getByText("Office › Desk")).toBeVisible();
  await expect(panel.getByText("Travel policy.pdf")).toBeVisible();
  await expect(page.getByRole("row", { name: /Travel insurance/ })).toBeVisible();
  await expect(dock).toHaveText(new RegExp(`${before + 1}$`));

  await panel.getByRole("button", { name: "Checked…" }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByText(/^Renews in (11|12) months$/)).toBeVisible();
  await expect(dock).toHaveText(new RegExp(`${before}$`));
});

test("changes an AI app makes land with Undo, and Activity takes back the rest", async ({ page }) => {
  // The preview plays Claude moving the projector, adding a laser measure,
  // extending the drill's warranty and adding bike insurance.
  await page.goto("/?aichanges#/");
  const toast = (name: string) => page.getByRole("group", { name });
  await expect(toast("Added Bike insurance")).toBeVisible({ timeout: 15_000 });
  await toast("Added Laser measure").getByRole("button", { name: "Undo" }).click();
  await expect(toast("Added Laser measure")).toHaveCount(0);
  const gone = await search(page, "laser measure");
  await expect(gone.getByRole("link", { name: /^Laser measure/ })).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: /^Activity/ }).click();
  await expect(page.getByRole("heading", { name: "Activity", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Undo the 3 left" }).click();
  await expect(page.getByRole("status").getByText("Undid 3 changes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "All undone" })).toBeDisabled();

  // The projector is back where it was.
  await page.getByRole("link", { name: "Projector", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Projector", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByText("TV cabinet").first()).toBeVisible();
});

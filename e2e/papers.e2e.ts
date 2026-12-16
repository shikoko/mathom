// Papers, end to end in the browser preview: a paper added with its PDF has
// the words on its pages read, so they can be found on Papers and in
// Search, and it shows on the page of the item it's for.

import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 840 } });

test("a paper added with its PDF is found by the words on its pages", async ({ page }) => {
  await page.goto("/#/papers");
  await expect(page.getByRole("heading", { name: "Papers", level: 1 })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // Paths are from the repository's root, where the tests run.
  await (await chooser).setFiles("e2e/files/Warranty card.pdf");

  const form = page.getByRole("dialog", { name: "Add a paper" });
  // Its name comes from the file's.
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Warranty card");
  await form.getByRole("button", { name: "Receipts", exact: true }).click();
  await form.getByLabel("Number").fill("EW-55120");
  await form.getByLabel("The original is kept in").selectOption({ label: "Office › Desk" });
  await form.getByLabel("For the item").selectOption({ label: "Laptop" });
  await form.getByRole("button", { name: "Add", exact: true }).click();

  // It opens beside the list on its first page.
  const panel = page.getByRole("complementary", { name: "Warranty card" });
  await expect(panel.getByText("EW-55120")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Office › Desk" })).toBeVisible();
  await expect(panel.locator("canvas")).toBeVisible();
  await expect(panel.getByText("1 / 2")).toBeVisible();

  // A word on its second page finds it, and opens it there.
  await page.getByRole("textbox", { name: "Find words in your papers" }).fill("accidental");
  const hit = page.getByRole("button", { name: /P2 .*accidental damage/ });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(panel.getByText("2 / 2")).toBeVisible();
  await expect(panel.locator("mark")).toHaveCount(1);

  // Search finds it too.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Search" }).click();
  await page.getByRole("searchbox", { name: "Search things and places" }).fill("accidental");
  await expect(page.getByRole("region", { name: "Search" }).getByRole("link", { name: /Warranty card/ })).toBeVisible();

  // And the laptop's page shows it.
  await page.goto("/#/items");
  await page.getByRole("link", { name: /^Laptop/ }).first().click();
  await expect(page.getByRole("link", { name: /Warranty card/ })).toBeVisible();
});

// The assistant and papers, end to end in the browser preview with the
// assistant on (`?ai`): it reads a photo of a receipt, its facts show where
// they are on the photo and its words can be found from then on, and a
// question typed in the find box is answered with the words on the page,
// lit there.

import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 } });

test("the assistant reads a paper, and answers a question from the page it's on", async ({ page }) => {
  await page.goto("/?ai#/papers");
  await expect(page.getByRole("heading", { name: "Papers", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: /^Northgate receipt/ }).first().click();
  const receipt = page.getByRole("complementary", { name: "Northgate receipt" });
  await receipt.getByRole("button", { name: "Have the assistant read it" }).click();
  await expect(receipt.getByText(/READING 1 PAGE/)).toBeVisible();
  await expect(receipt.getByText("Read by Haiku 5.5")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Read Northgate receipt. Filled in its date.")).toBeVisible();
  await expect(receipt.getByText("Six things from Northgate")).toBeVisible();

  // A fact shows where it is on the photo.
  await receipt.getByRole("button", { name: /^Total EUR 149\.37/ }).click();
  await expect(receipt.locator(".spot")).toBeVisible();

  // The words on the photo can be found now.
  const find = page.getByRole("textbox", { name: "Find words in your papers" });
  await find.fill("HDMI");
  await expect(page.getByRole("button", { name: /P1 .*HDMI cable/ })).toBeVisible();

  // A question is asked with Enter, and answered from the page it's on.
  await find.fill("How much notice do I need to leave the flat?");
  await expect(page.getByText("Press Enter to ask the assistant.")).toBeVisible();
  await find.press("Enter");
  const answer = page.getByRole("region", { name: "Answer" });
  await expect(answer.getByRole("img", { name: "2 months" })).toBeVisible({ timeout: 10_000 });
  await expect(answer.getByText("“not less than two months' notice in writing”")).toBeVisible();
  await expect(answer.getByRole("button", { name: "Tenancy agreement, page 2" })).toBeVisible();

  // The paper opens on that page with the quote lit, word by word.
  const lease = page.getByRole("complementary", { name: "Tenancy agreement" });
  await expect(lease.getByText("2 / 3")).toBeVisible();
  await expect(lease.locator("mark")).toHaveCount(8);

  // What the papers don't say isn't made up.
  await find.fill("What colour is the sofa?");
  await find.press("Enter");
  await expect(answer.getByText("Your papers don't say.", { exact: false })).toBeVisible({ timeout: 10_000 });
  await expect(answer.getByRole("img")).toHaveCount(0);
});

test("a question says to turn the assistant on while it's off", async ({ page }) => {
  await page.goto("/#/papers");
  await page.getByRole("textbox", { name: "Find words in your papers" }).fill("When does my passport end?");
  await expect(page.getByRole("link", { name: "Settings › AI assistant" })).toBeVisible();
  await expect(page.getByText("Press Enter to ask the assistant.")).toHaveCount(0);
});

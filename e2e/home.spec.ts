import { expect, test, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

/** The app's Home link, in its main navigation. */
const home = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Home" });

/** Adds a row to the pattern part `part` through its add-row form. */
async function addRow(page: Page, part: string, instruction: string) {
  const section = region(page, part);
  await section.getByLabel("Instruction").fill(instruction);
  await section.getByRole("button", { name: "Add row" }).click();
  await expect(section.getByLabel("Instruction")).toHaveValue("");
}

test("a new maker's home guides them to set up their nook", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  const getStarted = region(page, "Get started");
  await expect(
    getStarted.getByRole("link", { name: "Add your supplies" }),
  ).toBeVisible();
  await expect(
    getStarted.getByRole("link", { name: "Write up a pattern" }),
  ).toBeVisible();
  await expect(region(page, "In progress")).toContainText(
    "Nothing in progress.",
  );
  await expect(region(page, "Low stock")).toContainText(
    "Add your supplies to be told when they run low.",
  );
  await expect(page.getByRole("link", { name: "Continue" })).toHaveCount(0);

  await getStarted.getByRole("link", { name: "Write up a pattern" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "New pattern" }),
  ).toBeVisible();
});

test("maker continues from their bookmarks and stops the timer from home", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  const main = page.getByRole("main");

  // A bear: a Body of two rows and an Arm made twice, of two rows.
  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Bear");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByRole("link", { name: "Write instructions" }).click();
  const addPart = region(page, "Add part");
  await addPart.getByLabel("Part name").fill("Body");
  await addPart.getByRole("button", { name: "Add part" }).click();
  await expect(region(page, "Body")).toBeVisible();
  await addPart.getByLabel("Part name").fill("Arm");
  await addPart.getByLabel("How many to make").fill("2");
  await addPart.getByRole("button", { name: "Add part" }).click();
  await expect(region(page, "Arm")).toBeVisible();
  await addRow(page, "Body", "6 sc in MR");
  await addRow(page, "Body", "inc x6");
  await addRow(page, "Arm", "5 sc in MR");
  await addRow(page, "Arm", "sc x5");

  // Start it, and stop mid-row on the Body's second row.
  await page.goto("/patterns");
  await page.getByRole("link", { name: "Bear" }).click();
  await page.getByRole("link", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Start project" }).click();
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move" }).click();
  await expect(main.getByText("In progress · From the pattern")).toBeVisible();
  const third = region(page, "Body").getByRole("button", {
    name: "Bookmark stitch 3 of row 2: inc",
  });
  await third.click();
  await expect(third).toHaveAttribute("aria-current", "step");
  // Once the change shown at once is saved.
  await page.waitForLoadState("networkidle");

  // One bookmark: Continue goes straight to it.
  await home(page).click();
  await expect(region(page, "Get started")).toContainText("Add your supplies");
  await expect(
    region(page, "Get started").getByRole("link", {
      name: "Write up a pattern",
    }),
  ).toHaveCount(0);
  await expect(region(page, "In progress")).toContainText(
    "0 of 3 parts done · 1 of 6 rows",
  );
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/projects\/.+#bookmark-/);
  await expect(third).toBeInViewport();

  // A second bookmark, at the end of an arm's first row: Continue asks.
  await region(page, "Arm #1").getByLabel("Row 1 done").check();
  await page.waitForLoadState("networkidle");
  await home(page).click();
  await page.getByRole("button", { name: "Continue" }).click();
  const chooser = page.getByRole("dialog", {
    name: "Continue from a bookmark",
  });
  await expect(chooser.getByRole("link")).toHaveText([
    /Bear · BodyRow 2, stitch 3/,
    /Bear · Arm #1After row 1/,
  ]);
  await chooser.getByRole("link", { name: /Arm #1/ }).click();
  await expect(page).toHaveURL(/\/projects\/.+#bookmark-/);
  await expect(
    region(page, "Arm #1").getByLabel("Row 1 done"),
  ).toBeInViewport();

  // The running timer shows on home, to stop there.
  await region(page, "Time worked")
    .getByRole("button", { name: "Start timer" })
    .click();
  await expect(
    region(page, "Time worked").getByRole("button", { name: "Stop timer" }),
  ).toBeVisible();
  await home(page).click();
  const timer = region(page, "Timer running");
  await expect(timer.getByRole("link", { name: "Bear" })).toBeVisible();
  await timer.getByRole("button", { name: "Stop" }).click();
  await expect(timer).toHaveCount(0);
});

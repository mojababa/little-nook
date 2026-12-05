import { expect, test, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// Session times show in the device's time zone.
test.use({ timezoneId: "Europe/Belgrade" });

const timer = (page: Page) =>
  page.getByRole("region", { name: "Time worked", exact: true });

/** Starts a freeform project named `name`, and stays on its page. */
async function startProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

test("maker times their work and fixes a forgotten timer", async ({ page }) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  const bear = await startProject(page, "Bear");
  const bunny = await startProject(page, "Bunny");
  const runningOn = (name: string) =>
    page.getByRole("link", { name: new RegExp(`Timer running on ${name}`) });

  // Start the timer: the app shell shows it, and it keeps running.
  await expect(timer(page)).toContainText("No time recorded yet.");
  await timer(page).getByRole("button", { name: "Start timer" }).click();
  await expect(
    timer(page).getByRole("button", { name: "Stop timer" }),
  ).toBeVisible();
  await expect(runningOn("Bunny")).toBeVisible();
  await page.reload();
  await expect(
    timer(page).getByRole("button", { name: "Stop timer" }),
  ).toBeVisible();

  // Starting it on another project stops the one running.
  await page.goto(bear);
  await expect(timer(page)).toContainText(
    "Your timer is running on Bunny: starting it here stops that one.",
  );
  await timer(page).getByRole("button", { name: "Start timer" }).click();
  await expect(runningOn("Bear")).toBeVisible();
  await expect(runningOn("Bunny")).toHaveCount(0);
  await timer(page).getByRole("button", { name: "Stop timer" }).click();
  await expect(runningOn("Bear")).toHaveCount(0);

  // Its session starts as Bunny's ended, to the second, though the form
  // shows minutes: saving it unchanged keeps it so.
  await timer(page)
    .getByRole("button", { name: /^Edit session:/ })
    .click();
  let dialog = page.getByRole("dialog", { name: "Edit session" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  // Add an hour and a half worked without the timer.
  await page.goto(bunny);
  await expect(
    timer(page).getByRole("button", { name: "Start timer" }),
  ).toBeVisible();
  await timer(page).getByRole("button", { name: "Add time" }).click();
  dialog = page.getByRole("dialog", { name: "Add time worked" });
  await dialog.getByLabel("Started").fill("2026-11-02T09:00");
  await dialog.getByLabel("Stopped").fill("2026-11-02T10:30");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(timer(page)).toContainText("1 h 30 min");

  // Time can't count twice.
  await timer(page).getByRole("button", { name: "Add time" }).click();
  dialog = page.getByRole("dialog", { name: "Add time worked" });
  await dialog.getByLabel("Started").fill("2026-11-02T10:00");
  await dialog.getByLabel("Stopped").fill("2026-11-02T11:00");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "It overlaps another of your sessions: time can't count twice.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Fix it: it stopped at 9:45.
  await timer(page)
    .getByRole("button", { name: /Edit session: Nov 2, 2026, 9:00\sAM/ })
    .click();
  dialog = page.getByRole("dialog", { name: "Edit session" });
  await expect(dialog.getByLabel("Stopped")).toHaveValue("2026-11-02T10:30");
  await dialog.getByLabel("Stopped").fill("2026-11-02T09:45");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(timer(page)).toContainText("0 h 45 min");

  // And delete it.
  await timer(page)
    .getByRole("button", { name: /Edit session: Nov 2, 2026, 9:00\sAM/ })
    .click();
  dialog = page.getByRole("dialog", { name: "Edit session" });
  page.once("dialog", (confirm) => confirm.accept());
  await dialog.getByRole("button", { name: "Delete session" }).click();
  await expect(dialog).toBeHidden();
  await expect(timer(page)).toContainText("0 h 0 min");
});

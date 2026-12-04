import { expect, test, type Locator } from "@playwright/test";

import {
  logIn,
  logOut,
  password,
  signUp,
  verifyEmail,
} from "./support/account";
import { pngFile } from "./support/files";
import { linkFromEmail, newEmailAddress } from "./support/mailbox";

/** Whether the image has loaded (it is served through a redirect). */
async function expectLoaded(image: Locator) {
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => element.naturalWidth),
    )
    .toBeGreaterThan(0);
}

test("maker sets their picture and name, and the workspace's name and currency until its first transaction", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await page.goto("/settings");

  const profile = page.getByRole("region", { name: "Profile" });
  await profile
    .getByLabel("Choose a picture")
    .setInputFiles(pngFile("me.png", [230, 120, 150]));
  await expectLoaded(profile.getByRole("img", { name: "Profile picture" }));
  await profile.getByLabel("Your name").fill("Ana Petrović");
  await profile.getByRole("button", { name: "Save name" }).click();
  await expect(profile.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(profile.getByLabel("Your name")).toHaveValue("Ana Petrović");
  await expectLoaded(profile.getByRole("img", { name: "Profile picture" }));

  const workspace = page.getByRole("region", { name: "Workspace" });
  await workspace.getByLabel("Workspace name").fill("Cosy Corner");
  await workspace.getByRole("button", { name: "Save name" }).click();
  await expect(workspace.getByRole("status")).toHaveText("Saved.");
  await workspace.getByLabel("Currency").selectOption("EUR");
  await workspace.getByRole("button", { name: "Change currency" }).click();
  await expect(
    workspace.getByRole("status").filter({ hasText: "Currency changed." }),
  ).toBeVisible();

  // The first transaction locks the currency.
  await page.goto("/finances");
  await page.getByRole("button", { name: "Add expense" }).click();
  await page.getByLabel("Amount (EUR)").fill("4.50");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/settings");
  await expect(workspace.getByLabel("Currency")).toBeDisabled();
  await expect(workspace).toContainText(
    "Your workspace has transactions recorded in EUR, so its currency can no longer change.",
  );
  await expect(
    workspace.getByRole("button", { name: "Change currency" }),
  ).toHaveCount(0);
});

test("maker changes their email once they open the link sent to the new address", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await page.goto("/settings");

  const section = page.getByRole("region", { name: "Email", exact: true });
  const newEmail = newEmailAddress();
  await section.getByLabel("New email address").fill(newEmail);
  await section.getByRole("button", { name: "Change email" }).click();
  await expect(section.getByRole("status")).toContainText(
    `We've sent a link to ${newEmail}.`,
  );
  await expect(section).toContainText(`You log in with ${email}.`);

  await page.goto(await linkFromEmail(newEmail, "Confirm your new email"));
  await expect(page.getByRole("main").getByRole("status").first()).toHaveText(
    "Your new email address is confirmed. Log in with it from now on.",
  );
  await expect(section).toContainText(`You log in with ${newEmail}.`);

  await logOut(page);
  await logIn(page, newEmail);
});

test("maker changes their password, then deletes their account", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await page.goto("/settings");

  const security = page.getByRole("region", { name: "Password and sessions" });
  const newPassword = "granny-squares-2027";
  await security.getByLabel("Current password").fill("not-my-password");
  await security.getByLabel("New password").fill(newPassword);
  await security.getByRole("button", { name: "Change password" }).click();
  await expect(security.getByRole("alert")).toHaveText(
    "That password isn't right.",
  );
  await security.getByLabel("Current password").fill(password);
  await security.getByRole("button", { name: "Change password" }).click();
  await expect(security.getByRole("status")).toHaveText(
    "Your password is changed.",
  );

  await page
    .getByRole("region", { name: "Delete account" })
    .getByRole("button", { name: "Delete account…" })
    .click();
  const confirm = page.getByRole("dialog", { name: "Delete your account?" });
  await confirm.getByLabel("Password").fill(password);
  await confirm.getByRole("button", { name: "Delete for good" }).click();
  await expect(confirm.getByRole("alert")).toHaveText(
    "That password isn't right.",
  );
  await confirm.getByLabel("Password").fill(newPassword);
  await confirm.getByRole("button", { name: "Delete for good" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "That email and password" }),
  ).toContainText("That email and password don't match.");
});

test("logging out of all devices ends the session on each of them", async ({
  page,
  browser,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  const phone = await (await browser.newContext()).newPage();
  await logIn(phone, email);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Log out of all devices" }).click();
  await expect(page).toHaveURL("/login");

  await phone.goto("/home");
  await expect(phone).toHaveURL(/\/login/);
});

import { expect, type Page } from "@playwright/test";

import { linkFromEmail } from "./mailbox";

export const password = "chunky-yarn-2026";

/** Signs up through the English sign-up page, choosing RSD. */
export async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Ana");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Currency").selectOption("RSD");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Check your email" }),
  ).toBeVisible();
}

/** Opens the emailed verification link, which logs the user in. */
export async function verifyEmail(page: Page, email: string) {
  await page.goto(await linkFromEmail(email, "Confirm your email"));
  await expect(page).toHaveURL("/home");
}

/** Logs in through the (English) log-in page. */
export async function logIn(
  page: Page,
  email: string,
  withPassword = password,
) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(withPassword);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/home");
}

export async function logOut(page: Page) {
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL("/login");
}

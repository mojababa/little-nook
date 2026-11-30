import { expect, test } from "@playwright/test";

import { logIn, signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("visitor switches the public pages to Serbian and back", async ({
  page,
}) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");

  await footer.getByLabel("Language").selectOption("Srpski");

  await expect(page.locator("html")).toHaveAttribute("lang", "sr-Latn");
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { level: 3, name: "Zalihe" }),
  ).toBeVisible();
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Prijava" }),
  ).toBeVisible();

  // Dates are written the Serbian way.
  await footer.getByRole("link", { name: "Politika privatnosti" }).click();
  await expect(page).toHaveURL("/privacy");
  await expect(page).toHaveTitle("Politika privatnosti · Little Nook");
  await expect(
    page.getByText("Poslednja izmena: 24. novembar 2026."),
  ).toBeVisible();

  await footer.getByLabel("Jezik").selectOption("English");
  await expect(
    page.getByRole("heading", { level: 1, name: "Privacy Policy" }),
  ).toBeVisible();
  await expect(page.getByText("Last updated: November 24, 2026")).toBeVisible();
});

test("user switches to Serbian in settings, and it follows them to another device", async ({
  page,
  browser,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" })
    .click();
  await page.getByLabel("Language").selectOption("Srpski");

  await expect(
    page.getByRole("heading", { level: 1, name: "Podešavanja" }),
  ).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Glavni meni" });
  for (const section of ["Početna", "Zalihe", "Šeme", "Projekti", "Ponude"]) {
    await expect(nav.getByRole("link", { name: section })).toBeVisible();
  }

  // Amounts are formatted the Serbian way.
  await nav.getByRole("link", { name: "Početna" }).click();
  await expect(page.getByText("Zdravo, Ana!")).toBeVisible();
  await expect(
    page.getByText("Iznosi su u valuti srpski dinar, na primer 1.234,50 RSD."),
  ).toBeVisible();

  // Another device starts in English, and switches on logging in.
  const otherDevice = await browser.newContext();
  const otherPage = await otherDevice.newPage();
  await logIn(otherPage, email);
  await expect(
    otherPage
      .getByRole("navigation", { name: "Glavni meni" })
      .getByRole("link", { name: "Zalihe" }),
  ).toBeVisible();
  await expect(otherPage.locator("html")).toHaveAttribute("lang", "sr-Latn");

  // Switching back on that device reaches the first one, which stayed
  // logged in, the next time it opens the app.
  await otherPage.goto("/settings");
  await otherPage.getByLabel("Jezik").selectOption("English");
  await expect(
    otherPage.getByRole("heading", { level: 1, name: "Settings" }),
  ).toBeVisible();
  await otherDevice.close();

  await page.goto("/inventory");
  await expect(
    page.getByRole("heading", { level: 1, name: "Inventory" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", {
      name: "Inventory",
    }),
  ).toBeVisible();
});

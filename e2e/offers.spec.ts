import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("maker lists an offer, makes a piece of it and sees it in stock", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // A pattern to make the offer's pieces from.
  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Bunny pattern");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page).toHaveURL(/\/patterns\/[0-9a-f-]{36}$/);

  // The offer, made to order until a piece is done.
  await page.goto("/offers");
  await page.getByRole("link", { name: "New offer" }).click();
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByLabel("Pattern").selectOption({ label: "Bunny pattern" });
  await page.getByLabel(/Listed price/).fill("3500");
  await page.getByRole("button", { name: "Add offer" }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  const offer = page.url();
  await expect(page.getByText("Made to order").first()).toBeVisible();

  // Starting a project from it picks its pattern and the offer.
  await page.getByRole("link", { name: "Start a project" }).click();
  await expect(page.getByRole("combobox", { name: "Pattern" })).toHaveValue(
    /[0-9a-f-]{36}/,
  );
  await expect(page.getByRole("combobox", { name: "Offer" })).toHaveValue(
    /[0-9a-f-]{36}/,
  );
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}(#.*)?$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Sleepy bunny" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sleepy bunny" })).toBeVisible();

  // Finishing it keeps it a piece of the offer.
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByLabel("Column")).toHaveValue("in_progress");
  await page.getByLabel("Column").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const finish = page.getByRole("dialog", { name: "Finish Sleepy bunny" });
  await expect(finish.getByLabel("A piece of the offer")).toHaveValue(
    /[0-9a-f-]{36}/,
  );
  await finish.getByRole("button", { name: "Mark as done" }).click();
  await expect(finish).toBeHidden();

  // The offer counts it as finished stock.
  await page.goto(offer);
  await expect(page.getByText("1 ready to sell")).toBeVisible();
  const pieces = page.getByRole("region", { name: "Finished pieces" });
  await expect(
    pieces.getByRole("link", { name: "Sleepy bunny" }),
  ).toBeVisible();
  await page.goto("/offers");
  await expect(page.getByText("1 ready to sell")).toBeVisible();

  // With a piece linked, it can only be archived.
  await page.goto(offer);
  await page.getByRole("link", { name: "Edit" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByText(/can.t be deleted. Archive it instead/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("This offer is archived")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start a project" })).toHaveCount(
    0,
  );
});

test("maker sets their rate and markup and prices an offer from its estimate", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page.goto("/settings");
  const workspace = page.getByRole("region", { name: "Workspace" });
  await workspace.getByLabel(/Hourly rate/).fill("12");
  await workspace.getByLabel(/Materials markup/).fill("25");
  await workspace.getByRole("button", { name: "Save pricing" }).click();
  await expect(
    workspace.getByRole("status").filter({ hasText: "Saved." }),
  ).toBeVisible();

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Bunny pattern");
  await page.getByLabel("Estimated hours to make").fill("3");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page).toHaveURL(/\/patterns\/[0-9a-f-]{36}$/);

  // Priced from the pattern's estimate at the workspace's rate.
  await page.goto("/offers/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByLabel("Pattern").selectOption({ label: "Bunny pattern" });
  await page.getByRole("button", { name: "Add offer" }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  const offer = page.url();
  const pricing = page.getByRole("region", { name: "Pricing" });
  await expect(pricing).toContainText("3 h · the pattern's estimate");
  await expect(pricing).toContainText("your workspace's");
  await expect(pricing).toContainText(/Suggested price\s*\D*36\.00/);

  // Its own hours change the suggestion, which the listed price can take.
  // Opened afresh: the new offer's form, with the same fields, stays
  // mounted (hidden) after client-side navigation.
  await page.goto(`${offer}/edit`);
  await page.getByLabel("Hours to make one").fill("2");
  await expect(page.getByText(/^Suggested price: \D*24\.00$/)).toBeVisible();
  await page.getByRole("button", { name: "Use suggested price" }).click();
  await expect(page.getByLabel(/Listed price/)).toHaveValue("24");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  await expect(pricing).toContainText("2 h · set on this offer");
  await expect(page.getByRole("main").locator("dl").first()).toContainText(
    /Listed price\s*\D*24\.00/,
  );
});

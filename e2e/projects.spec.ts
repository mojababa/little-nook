import { expect, test, type Locator, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

/** A column of the project board. */
const column = (page: Page, status: string) =>
  page.getByRole("region", { name: "Project board" }).getByRole("region", {
    name: status,
    exact: true,
  });

/** Drags `card` onto `target` with the mouse, as dnd-kit expects. */
async function drag(page: Page, card: Locator, target: Locator) {
  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 12 });
  await page.mouse.up();
}

test("maker starts a project from a pattern and moves it on the board", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  const main = page.getByRole("main");

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByLabel("Overview").fill("Soft and round");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByRole("link", { name: "Start a project" }).click();

  // The pattern is picked; the project takes its name.
  await expect(page.getByLabel("Pattern")).toHaveValue(/.+/);
  await page.getByLabel("Client").fill("Mila");
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sleepy bunny" }),
  ).toBeVisible();
  await expect(main.getByText("Wishlist · From the pattern")).toBeVisible();
  await expect(main.getByText("Soft and round")).toBeVisible();

  // Drag it from Wishlist to Planned; Done takes no cards yet.
  await page.getByRole("link", { name: "All projects" }).click();
  const card = column(page, "Wishlist").getByRole("listitem");
  await expect(card).toHaveText(/Sleepy bunny.*For Mila/);
  await drag(page, card, column(page, "Done"));
  await expect(column(page, "Wishlist").getByRole("listitem")).toHaveCount(1);
  const saved = page.waitForResponse(
    (response) => response.request().method() === "POST",
  );
  await drag(page, card, column(page, "Planned"));
  await expect(column(page, "Planned").getByRole("listitem")).toHaveText([
    /Sleepy bunny/,
  ]);
  await saved;
  await page.reload();
  await expect(column(page, "Planned").getByRole("listitem")).toHaveText([
    /Sleepy bunny/,
  ]);
  await expect(column(page, "Wishlist").getByRole("listitem")).toHaveCount(0);

  // Agree a due date and price.
  await page.getByRole("link", { name: "Sleepy bunny" }).click();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Due date").fill("2027-01-15");
  await page.getByLabel(/Agreed price/).fill("30");
  await page.getByLabel("Notes").fill("Blue eyes");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(main.getByText("January 15, 2027")).toBeVisible();
  await expect(main.getByText(/RSD\s30\.00/)).toBeVisible();
  await expect(main.getByText("Blue eyes")).toBeVisible();

  // Move it on from its page, then make a second one.
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move" }).click();
  await expect(main.getByText("In progress · From the pattern")).toBeVisible();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(main.getByText("Planned · From the pattern")).toBeVisible();
  await expect(main.getByText("Blue eyes")).toBeVisible();

  await page.getByRole("link", { name: "All projects" }).click();
  await expect(column(page, "Planned").getByRole("listitem")).toHaveText([
    /Sleepy bunny.*For Mila.*Due Jan 15, 2027/,
  ]);
  await expect(column(page, "In progress").getByRole("listitem")).toHaveText([
    /Sleepy bunny/,
  ]);
});

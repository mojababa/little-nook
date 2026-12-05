import { expect, test, type Locator, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

/** A column of the project board. */
const column = (page: Page, status: string) =>
  page.getByRole("region", { name: "Project board" }).getByRole("region", {
    name: status,
    exact: true,
  });

/** Resolves once the board has saved a move to the column `to`. */
const moveSaved = (page: Page, to: string) =>
  page.waitForResponse((response) => {
    const request = response.request();
    return (
      request.method() === "POST" &&
      // A form field holding just the column, however the action names it.
      (request.postData() ?? "").includes(`\r\n\r\n${to}\r\n`)
    );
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
  const saved = moveSaved(page, "planned");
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

  // By keyboard: one arrow press reaches the next column that takes it.
  const savedPaused = moveSaved(page, "paused");
  await column(page, "In progress")
    .getByRole("button", { name: "Move Sleepy bunny" })
    .press("Space");
  // What a screen reader hears, as the drag goes.
  const announced = page.locator("[id^=DndLiveRegion]");
  await expect(announced).toHaveText("Picked up Sleepy bunny, in In progress.");
  await page.keyboard.press("ArrowRight");
  await expect(announced).toHaveText("Sleepy bunny is over Paused.");
  await page.keyboard.press("Space");
  await savedPaused;
  await expect(column(page, "Paused").getByRole("listitem")).toHaveText([
    /Sleepy bunny/,
  ]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  /**
   * Drags `card` onto `target` by touch: a press held past the board's
   * short delay, then a slide, as a finger does.
   */
  async function touchDrag(page: Page, card: Locator, target: Locator) {
    const from = (await card.boundingBox())!;
    const to = (await target.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      x: number,
      y: number,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    const start = { x: from.x + from.width / 2, y: from.y + 10 };
    const end = { x: to.x + to.width / 2, y: to.y + 40 };
    await touch("touchStart", start.x, start.y);
    await page.waitForTimeout(400);
    for (let step = 1; step <= 12; step++) {
      await touch(
        "touchMove",
        start.x + ((end.x - start.x) * step) / 12,
        start.y + ((end.y - start.y) * step) / 12,
      );
    }
    await touch("touchEnd", end.x, end.y);
  }

  test("maker drags a card to another column", async ({ page }) => {
    const email = newEmailAddress();
    await signUp(page, email);
    await verifyEmail(page, email);

    await page.goto("/projects/new");
    await page.getByLabel("Name").fill("Granny square blanket");
    await page.getByRole("button", { name: "Start project" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Granny square blanket" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "All projects" }).click();

    const card = column(page, "Wishlist").getByRole("listitem");
    const saved = moveSaved(page, "planned");
    await touchDrag(page, card, column(page, "Planned"));
    await expect(column(page, "Planned").getByRole("listitem")).toHaveText([
      /Granny square blanket/,
    ]);
    await saved;
    await page.reload();
    await expect(column(page, "Planned").getByRole("listitem")).toHaveText([
      /Granny square blanket/,
    ]);
  });
});

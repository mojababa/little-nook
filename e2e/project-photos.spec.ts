import { expect, test, type Locator } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { pdfFile, pngFile } from "./support/files";
import { newEmailAddress } from "./support/mailbox";

/** Whether the image has loaded (it is served through a redirect). */
async function expectLoaded(image: Locator) {
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => element.naturalWidth),
    )
    .toBeGreaterThan(0);
}

test("maker adds photos to a project, picks the cover the board shows and deletes one", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page.goto("/projects/new");
  await page.getByLabel("Name").fill("Bunny for Mila");
  await page.getByRole("button", { name: "Start project" }).click();
  const photos = page.getByRole("region", { name: "Photos" });
  await expect(photos).toContainText("No photos yet.");

  // Several at once; one the app doesn't take as a photo.
  await photos
    .getByLabel("Add photos")
    .setInputFiles([
      pngFile("Head done.png", [230, 120, 150]),
      pngFile("Finished.png", [120, 150, 230]),
      pdfFile("Chart.pdf", "Round 1"),
    ]);
  await expect(photos.getByRole("alert")).toContainText(
    "Chart.pdf: Only JPEG, PNG, WebP or GIF images can be added as photos.",
  );
  const head = photos.getByRole("button", {
    name: "Open photo 1: Head done.png",
  });
  const finished = photos.getByRole("button", {
    name: "Open photo 2: Finished.png",
  });
  await expectLoaded(finished.locator("img"));
  // The first is the cover.
  await expect(photos.getByRole("listitem").first()).toContainText("Cover");

  // The gallery opens a photo full size; page to the other, make it the cover.
  await head.click();
  const viewer = page.getByRole("dialog");
  await expectLoaded(viewer.getByRole("img", { name: "Head done.png" }));
  await expect(viewer).toContainText("Photo 1 of 2");
  await viewer.getByRole("button", { name: "Next photo" }).click();
  await expectLoaded(viewer.getByRole("img", { name: "Finished.png" }));
  await viewer.getByRole("button", { name: "Use as cover" }).click();
  await expect(
    viewer.getByRole("button", { name: "Use as cover" }),
  ).toBeHidden();
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(photos.getByRole("listitem").nth(1)).toContainText("Cover");
  await expectLoaded(
    page.getByRole("img", { name: "Cover of Bunny for Mila" }),
  );

  // The board's card shows the cover.
  await page.getByRole("link", { name: "All projects" }).click();
  const card = page
    .getByRole("region", { name: "Wishlist", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Bunny for Mila" });
  await expectLoaded(card.locator("img"));

  // Deleting a photo removes it, and its file.
  await card.getByRole("link", { name: "Bunny for Mila" }).click();
  const headSrc = await head.locator("img").getAttribute("src");
  expect((await page.request.get(headSrc!, { maxRedirects: 0 })).status()).toBe(
    302,
  );
  await head.click();
  page.once("dialog", (dialog) => void dialog.accept());
  await viewer.getByRole("button", { name: "Delete photo" }).click();
  await expect(viewer).toBeHidden();
  await expect(photos.getByRole("listitem")).toHaveCount(1);
  await expect(
    photos.getByRole("button", { name: "Open photo 1: Finished.png" }),
  ).toBeVisible();
  expect((await page.request.get(headSrc!, { maxRedirects: 0 })).status()).toBe(
    404,
  );
});

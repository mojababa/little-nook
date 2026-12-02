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

test("maker attaches a PDF and pictures to a pattern, reads the PDF on a phone and picks a cover", async ({
  page,
  browser,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  const files = page.getByRole("region", { name: "Files" });
  await expect(files).toContainText("No PDFs or pictures yet.");
  await files.getByRole("link", { name: "Add files" }).click();

  // Several at once; one the app doesn't take.
  await page
    .getByLabel("Add PDFs or pictures")
    .setInputFiles([
      pdfFile("Bunny chart.pdf", "Round 1: 6 sc in MR"),
      pngFile("Front.png", [230, 120, 150]),
      pngFile("Back.png", [120, 150, 230]),
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") },
    ]);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "notes.txt: Only PDFs and JPEG, PNG, WebP or GIF images can be attached.",
  );
  const actions = (name: string) =>
    page.getByRole("group", { name: `${name}: actions` });
  await expect(actions("Back.png")).toBeVisible();
  // The first picture is the cover; pick the other.
  await expect(
    page.getByRole("listitem").filter({ hasText: "Front.png" }),
  ).toContainText("Cover");
  await actions("Back.png")
    .getByRole("button", { name: "Use as cover" })
    .click();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Back.png" }),
  ).toContainText("Cover");

  // The pattern shows its cover, pictures and PDF.
  await page.getByRole("link", { name: "Back to the pattern" }).click();
  await expectLoaded(page.getByRole("img", { name: "Cover of Sleepy bunny" }));
  await expectLoaded(files.getByRole("img", { name: "Front.png" }));

  // The PDF opens in the app, fitted to a phone's screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await files.getByRole("link", { name: "Bunny chart.pdf" }).click();
  await expect(
    page.getByRole("heading", { name: "Bunny chart.pdf" }),
  ).toBeVisible();
  await expect(page.getByText("1 page")).toBeVisible();
  const firstPage = page.getByRole("img", { name: "Page 1 of 1" });
  await expect(firstPage).toBeVisible();
  const box = await firstPage.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  // It is drawn, not blank: some pixels are dark (the text).
  await expect
    .poll(() =>
      firstPage.evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas
          .getContext("2d")!
          .getImageData(0, 0, canvas.width, canvas.height);
        return data.some((value, index) => index % 4 === 0 && value < 100);
      }),
    )
    .toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  // The pattern list shows the cover and finds the pattern by its PDF.
  await page.goto("/patterns");
  await page.getByLabel("Content").selectOption("PDFs");
  await page.getByRole("button", { name: "Filter" }).click();
  const entry = page.getByRole("listitem").filter({ hasText: "Sleepy bunny" });
  await expect(entry).toContainText("PDFs");
  await expectLoaded(entry.locator("img"));

  // Another maker, logged in, gets nothing for it.
  const cover = await entry.locator("img").getAttribute("src");
  const stranger = await (await browser.newContext()).newPage();
  const strangerEmail = newEmailAddress();
  await signUp(stranger, strangerEmail);
  await verifyEmail(stranger, strangerEmail);
  const response = await stranger.request.get(cover!, { maxRedirects: 0 });
  expect(response.status()).toBe(404);
  await stranger.context().close();

  // Removing the PDF deletes it.
  await page.goto("/patterns");
  await page.getByRole("link", { name: "Sleepy bunny" }).click();
  await files.getByRole("link", { name: "Add or remove files" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await actions("Bunny chart.pdf")
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(actions("Bunny chart.pdf")).toBeHidden();
  await expect(actions("Front.png")).toBeVisible();
});

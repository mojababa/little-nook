import { expect, test, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

/** Adds a row to the part `part` through its open add-row form. */
async function addRow(
  page: Page,
  part: string,
  row: { instruction: string; stitches?: string; note?: string },
) {
  const section = partSection(page, part);
  await section.getByLabel("Instruction").fill(row.instruction);
  await section.getByLabel("Stitches").fill(row.stitches ?? "");
  await section.getByLabel("Note").fill(row.note ?? "");
  await section.getByRole("button", { name: "Add row" }).click();
  await expect(section.getByLabel("Instruction")).toHaveValue("");
}

function partSection(page: Page, part: string) {
  return page.getByRole("region", { name: part, exact: true });
}

/** The rows of `part` as shown: "1. 6 sc in MR (6)". */
function rowsOf(page: Page, part: string) {
  return partSection(page, part).getByRole("listitem");
}

test("maker writes a pattern's instructions part by part, row by row", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page.getByText("No written instructions yet.")).toBeVisible();
  await page.getByRole("link", { name: "Write instructions" }).click();

  // Parts, one of them made twice.
  const addPart = page.getByRole("region", { name: "Add part" });
  await addPart.getByLabel("Part name").fill("Head");
  await addPart.getByRole("button", { name: "Add part" }).click();
  await expect(partSection(page, "Head")).toBeVisible();
  await addPart.getByLabel("Part name").fill("Ear");
  await addPart.getByLabel("How many to make").fill("2");
  await addPart.getByRole("button", { name: "Add part" }).click();
  await expect(partSection(page, "Ear")).toContainText("Make 2");

  // Rows, typed one after another.
  await addRow(page, "Head", { instruction: "6 sc in MR", stitches: "6" });
  await addRow(page, "Head", { instruction: "inc x6", stitches: "12" });
  await addRow(page, "Head", {
    instruction: "(sc, inc) x6",
    stitches: "18",
    note: "Place the eyes",
  });
  await expect(rowsOf(page, "Head")).toHaveText([
    /^1\..*6 sc in MR \(6\)/,
    /^2\..*inc x6 \(12\)/,
    /^3\..*\(sc, inc\) x6 \(18\).*Place the eyes/,
  ]);

  // Tapping a row offers its actions: move the last one up.
  const head = partSection(page, "Head");
  await head.getByRole("button", { name: /Row 3/ }).click();
  await head
    .getByRole("group", { name: "Row 3: actions" })
    .getByRole("button", { name: "Move up" })
    .click();
  // It stays selected under its new number.
  const moved = head.getByRole("group", { name: "Row 2: actions" });
  await expect(rowsOf(page, "Head")).toHaveText([
    /^1\..*6 sc in MR/,
    /^2\..*\(sc, inc\) x6/,
    /^3\..*inc x6/,
  ]);

  // Duplicate it, then delete the original: numbers close up.
  await moved.getByRole("button", { name: "Duplicate" }).click();
  await expect(rowsOf(page, "Head")).toHaveCount(4);
  await moved.getByRole("button", { name: "Delete" }).click();
  await expect(rowsOf(page, "Head")).toHaveText([
    /^1\..*6 sc in MR/,
    /^2\..*\(sc, inc\) x6/,
    /^3\..*inc x6/,
  ]);

  // Edit a row.
  await head.getByRole("button", { name: /Row 3/ }).click();
  await head
    .getByRole("group", { name: "Row 3: actions" })
    .getByRole("button", { name: "Edit" })
    .click();
  await head.getByLabel("Row 3").fill("inc x6, sc around");
  await head.getByRole("button", { name: "Save" }).click();
  await expect(rowsOf(page, "Head").nth(2)).toContainText("inc x6, sc around");

  // A refused row keeps what was typed.
  await addRow(page, "Ear", { instruction: "4 sc in MR", stitches: "4" });
  const ear = partSection(page, "Ear");
  await ear.getByLabel("Instruction").fill("inc x4");
  await ear.getByLabel("Stitches").fill("eight");
  await ear.getByRole("button", { name: "Add row" }).click();
  // It marks the stitches, the input to fix.
  const stitches = ear.getByLabel("Stitches");
  await expect(stitches).toHaveAttribute("aria-invalid", "true");
  await expect(stitches).toHaveAccessibleDescription(
    /^Enter the stitches as a whole number/,
  );
  await expect(stitches).toBeFocused();
  await expect(ear.getByLabel("Instruction")).toHaveValue("inc x4");

  // Move the ears above the head.
  await ear
    .getByRole("group", { name: "Ear: actions" })
    .getByRole("button", { name: "Move up" })
    .click();
  await expect(
    page.getByRole("heading", { level: 2 }).filter({ hasText: /Ear|Head/ }),
  ).toHaveText([/Ear/, /Head/]);

  // The pattern shows the instructions grouped by part.
  await page.getByRole("link", { name: "Back to the pattern" }).click();
  const instructions = page.getByRole("region", { name: "Instructions" });
  await expect(instructions.getByRole("heading", { level: 3 })).toHaveText([
    /Ear.*Make 2/,
    "Head",
  ]);
  await expect(instructions.getByRole("listitem")).toHaveText([
    /^1\..*4 sc in MR \(4\)/,
    /^1\..*6 sc in MR \(6\)/,
    /^2\..*\(sc, inc\) x6 \(18\).*Place the eyes/,
    /^3\..*inc x6, sc around/,
  ]);

  // And the pattern list finds it by its written rows.
  await page.goto("/patterns");
  await page.getByLabel("Content").selectOption("Written rows");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("link", { name: /Sleepy bunny/ })).toBeVisible();
});

test("maker types rows with the stitch buttons, in their own terms", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Round cushion");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByRole("link", { name: "Write instructions" }).click();
  const addPart = page.getByRole("region", { name: "Add part" });
  await addPart.getByLabel("Part name").fill("Top");
  await addPart.getByRole("button", { name: "Add part" }).click();

  // The buttons type at the cursor, joined the way rows are written.
  const top = partSection(page, "Top");
  const bar = top.getByRole("group", { name: "Stitch buttons" });
  const instruction = top.getByLabel("Instruction");
  await instruction.fill("6");
  await bar.getByRole("button", { name: "Insert sc" }).click();
  await expect(instruction).toHaveValue("6 sc");
  await bar.getByRole("button", { name: "Insert Group" }).click();
  await bar.getByRole("button", { name: "Insert sc" }).click();
  await bar.getByRole("button", { name: "Insert inc" }).click();
  await expect(instruction).toHaveValue("6 sc, (sc, inc)");
  await expect(instruction).toBeFocused();
  await page.keyboard.press("End");
  await bar.getByRole("button", { name: "Insert Repeat" }).click();
  await page.keyboard.type("6");
  await expect(instruction).toHaveValue("6 sc, (sc, inc) x6");

  // The row is read as stitches, repeats and all.
  await expect(top.getByText("Reads as 24 stitches:")).toBeVisible();
  await expect(
    top.getByRole("list", { name: "Reads as" }).getByRole("listitem"),
  ).toHaveCount(18);

  // A count that doesn't add up is pointed out, before and after saving.
  await top.getByLabel("Stitches").fill("20");
  await expect(
    top.getByText("The stitches add up to 24, not 20."),
  ).toBeVisible();
  await top.getByRole("button", { name: "Add row" }).click();
  await expect(instruction).toHaveValue("");
  await expect(
    top.getByText("The stitches add up to 24, not 20."),
  ).toBeVisible();

  // Rows it can't read are saved as written.
  await instruction.fill("sc in each st around");
  await expect(top.getByText("Not read as stitches")).toBeVisible();

  // In UK terms, the buttons and rows use UK names.
  await page.goto("/settings");
  await page.getByLabel("UK terms").check();
  await page.getByRole("button", { name: "Save terminology" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.goBack();
  await page.reload();
  await top.getByRole("button", { name: "Add row" }).click();
  await expect(bar.getByRole("button", { name: "Insert htr" })).toBeVisible();
  await instruction.fill("dc 4, htr2tog");
  await expect(top.getByText("Reads as 5 stitches:")).toBeVisible();
});

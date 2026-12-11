import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";

import {
  addPart,
  addRow,
  deletePart,
  deleteRow,
  duplicatePart,
  duplicateRow,
  getInstructions,
  movePart,
  moveRow,
  updatePart,
  updateRow,
} from "./instructions";
import { createPattern } from "./patterns";

async function newPattern(ctx: WorkspaceContext) {
  const created = await createPattern(ctx, {
    name: "Sleepy bunny",
    difficulty: "",
    estimatedHours: "",
    overview: "",
    links: [],
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

async function part(
  ctx: WorkspaceContext,
  patternId: string,
  name: string,
  repeatCount = "",
) {
  const added = await addPart(ctx, { patternId, name, repeatCount });
  if (!added.ok) throw new Error(added.error);
  return added.value.id;
}

async function row(
  ctx: WorkspaceContext,
  partId: string,
  instruction: string,
  details: { stitchCount?: string; note?: string } = {},
) {
  const added = await addRow(ctx, {
    partId,
    instruction,
    stitchCount: details.stitchCount ?? "",
    note: details.note ?? "",
  });
  if (!added.ok) throw new Error(added.error);
  return added.value.id;
}

describe("writing instructions", () => {
  test("keeps parts and their numbered rows in the order added", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    const arm = await part(ctx, patternId, " Arm ", "2");
    await row(ctx, head, "6 sc in MR", { stitchCount: "6" });
    await row(ctx, head, "inc x6", { stitchCount: "12", note: "Mark it" });
    await row(ctx, arm, "4 sc in MR");

    expect(await getInstructions(ctx, patternId)).toMatchObject([
      {
        name: "Head",
        repeatCount: 1,
        rows: [
          { number: 1, instruction: "6 sc in MR", stitchCount: 6, note: "" },
          {
            number: 2,
            instruction: "inc x6",
            stitchCount: 12,
            note: "Mark it",
          },
        ],
      },
      {
        name: "Arm",
        repeatCount: 2,
        rows: [{ number: 1, instruction: "4 sc in MR", stitchCount: null }],
      },
    ]);
  });
});

/** The instructions as "Part: 1 a, 2 b" lines, to compare orders at a glance. */
async function outline(ctx: WorkspaceContext, patternId: string) {
  return (await getInstructions(ctx, patternId)).map(
    (part) =>
      `${part.name}: ${part.rows.map((row) => `${row.number} ${row.instruction}`).join(", ")}`,
  );
}

describe("reordering", () => {
  test("moving a row renumbers the rows it passes", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    const a = await row(ctx, head, "a");
    await row(ctx, head, "b");
    await row(ctx, head, "c");
    const d = await row(ctx, head, "d");

    expect(await moveRow(ctx, { id: a, to: 3 })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await outline(ctx, patternId)).toEqual(["Head: 1 b, 2 c, 3 a, 4 d"]);

    await moveRow(ctx, { id: d, to: 1 });
    expect(await outline(ctx, patternId)).toEqual(["Head: 1 d, 2 b, 3 c, 4 a"]);
  });

  test("a row moved past either end stops there", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    const a = await row(ctx, head, "a");
    const b = await row(ctx, head, "b");

    await moveRow(ctx, { id: a, to: 5 });
    await moveRow(ctx, { id: b, to: 0 });

    expect(await outline(ctx, patternId)).toEqual(["Head: 1 b, 2 a"]);
  });

  test("moving a part keeps its rows", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    await row(ctx, head, "a");
    await part(ctx, patternId, "Body");
    const arm = await part(ctx, patternId, "Arm");
    await row(ctx, arm, "b");

    await movePart(ctx, { id: arm, to: 1 });
    expect(await outline(ctx, patternId)).toEqual([
      "Arm: 1 b",
      "Head: 1 a",
      "Body: ",
    ]);

    await movePart(ctx, { id: arm, to: 2 });
    expect(await outline(ctx, patternId)).toEqual([
      "Head: 1 a",
      "Arm: 1 b",
      "Body: ",
    ]);
  });
});

describe("duplicating", () => {
  test("a duplicated row follows the original, renumbering the rest", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    await row(ctx, head, "a");
    const b = await row(ctx, head, "b", { stitchCount: "12", note: "Here" });
    await row(ctx, head, "c");

    const copy = await duplicateRow(ctx, b);
    if (!copy.ok) throw new Error(copy.error);

    const [instructions] = await getInstructions(ctx, patternId);
    expect(instructions.rows).toMatchObject([
      { number: 1, instruction: "a" },
      { id: b, number: 2, instruction: "b", stitchCount: 12, note: "Here" },
      {
        id: copy.value.id,
        number: 3,
        instruction: "b",
        stitchCount: 12,
        note: "Here",
      },
      { number: 4, instruction: "c" },
    ]);
  });

  test("a duplicated part follows the original, with copies of its rows", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const arm = await part(ctx, patternId, "Arm", "2");
    await row(ctx, arm, "a", { stitchCount: "6" });
    await row(ctx, arm, "b");
    await part(ctx, patternId, "Body");

    const copy = await duplicatePart(ctx, arm);
    if (!copy.ok) throw new Error(copy.error);

    expect(await outline(ctx, patternId)).toEqual([
      "Arm: 1 a, 2 b",
      "Arm: 1 a, 2 b",
      "Body: ",
    ]);
    const [original, copied] = await getInstructions(ctx, patternId);
    expect(copied).toMatchObject({ id: copy.value.id, repeatCount: 2 });
    expect(copied.rows[0]).toMatchObject({ stitchCount: 6 });
    // The copy's rows are its own: changing them leaves the original be.
    await moveRow(ctx, { id: copied.rows[1].id, to: 1 });
    expect(await outline(ctx, patternId)).toEqual([
      "Arm: 1 a, 2 b",
      "Arm: 1 b, 2 a",
      "Body: ",
    ]);
    expect(original.id).toBe(arm);
  });
});

describe("deleting", () => {
  test("deleting a row renumbers the rows after it", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    await row(ctx, head, "a");
    const b = await row(ctx, head, "b");
    await row(ctx, head, "c");

    expect(await deleteRow(ctx, b)).toEqual({ ok: true, value: undefined });
    expect(await outline(ctx, patternId)).toEqual(["Head: 1 a, 2 c"]);

    // Numbers stay consistent for the next row added and moved.
    const d = await row(ctx, head, "d");
    await moveRow(ctx, { id: d, to: 2 });
    expect(await outline(ctx, patternId)).toEqual(["Head: 1 a, 2 d, 3 c"]);
  });

  test("deleting a part takes its rows and closes the gap", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    await part(ctx, patternId, "Head");
    const body = await part(ctx, patternId, "Body");
    await row(ctx, body, "a");
    const arm = await part(ctx, patternId, "Arm");

    expect(await deletePart(ctx, body)).toEqual({ ok: true, value: undefined });
    expect(await outline(ctx, patternId)).toEqual(["Head: ", "Arm: "]);

    await movePart(ctx, { id: arm, to: 1 });
    expect(await outline(ctx, patternId)).toEqual(["Arm: ", "Head: "]);
  });
});

describe("editing", () => {
  test("changes a part's name and repeat count, keeping its place", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const arm = await part(ctx, patternId, "Arm", "2");
    await part(ctx, patternId, "Body");

    expect(
      await updatePart(ctx, { id: arm, name: "Leg", repeatCount: "" }),
    ).toEqual({ ok: true, value: undefined });

    expect(await getInstructions(ctx, patternId)).toMatchObject([
      { name: "Leg", repeatCount: 1 },
      { name: "Body" },
    ]);
  });

  test("changes a row's details, keeping its number", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    await row(ctx, head, "a");
    const b = await row(ctx, head, "b", { stitchCount: "6", note: "x" });

    expect(
      await updateRow(ctx, {
        id: b,
        instruction: " (sc, inc) x6 ",
        stitchCount: " 18 ",
        note: "",
      }),
    ).toEqual({ ok: true, value: undefined });

    const [{ rows }] = await getInstructions(ctx, patternId);
    expect(rows[1]).toEqual({
      id: b,
      number: 2,
      instruction: "(sc, inc) x6",
      stitchCount: 18,
      note: "",
    });
  });

  test("refuses a part without a name or a repeat count below 1", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const arm = await part(ctx, patternId, "Arm");

    expect(
      await addPart(ctx, { patternId, name: " ", repeatCount: "" }),
    ).toEqual({ ok: false, fieldErrors: { name: "part-name-required" } });
    for (const repeatCount of ["0", "-1", "1.5", "two"]) {
      expect(
        await updatePart(ctx, { id: arm, name: "Arm", repeatCount }),
      ).toEqual({
        ok: false,
        fieldErrors: { repeatCount: "invalid-repeat-count" },
      });
    }
    expect(
      await updatePart(ctx, { id: arm, name: "", repeatCount: "two" }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        name: "part-name-required",
        repeatCount: "invalid-repeat-count",
      },
    });
    expect(await getInstructions(ctx, patternId)).toMatchObject([
      { name: "Arm", repeatCount: 1 },
    ]);
  });

  test("refuses a row without an instruction or with a stitch count below 1", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    const newRow = (instruction: string, stitchCount: string) =>
      addRow(ctx, { partId: head, instruction, stitchCount, note: "" });

    expect(await newRow("  ", "")).toEqual({
      ok: false,
      fieldErrors: { instruction: "instruction-required" },
    });
    for (const stitchCount of ["0", "6.5", "abc"]) {
      expect(await newRow("a", stitchCount)).toEqual({
        ok: false,
        fieldErrors: { stitchCount: "invalid-stitch-count" },
      });
    }
    expect(await newRow("", "six")).toEqual({
      ok: false,
      fieldErrors: {
        instruction: "instruction-required",
        stitchCount: "invalid-stitch-count",
      },
    });
    expect(await getInstructions(ctx, patternId)).toMatchObject([{ rows: [] }]);
  });
});

describe("another workspace", () => {
  test("can neither read nor change the instructions", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const head = await part(ctx, patternId, "Head");
    const a = await row(ctx, head, "a");
    const other = await createWorkspace();
    const notFound = { ok: false, error: "not-found" };

    expect(await getInstructions(other, patternId)).toEqual([]);
    expect(
      await addPart(other, { patternId, name: "Arm", repeatCount: "" }),
    ).toEqual(notFound);
    expect(
      await addRow(other, {
        partId: head,
        instruction: "b",
        stitchCount: "",
        note: "",
      }),
    ).toEqual(notFound);
    expect(
      await updatePart(other, { id: head, name: "Arm", repeatCount: "" }),
    ).toEqual(notFound);
    expect(
      await updateRow(other, {
        id: a,
        instruction: "b",
        stitchCount: "",
        note: "",
      }),
    ).toEqual(notFound);
    expect(await movePart(other, { id: head, to: 1 })).toEqual(notFound);
    expect(await moveRow(other, { id: a, to: 1 })).toEqual(notFound);
    expect(await duplicatePart(other, head)).toEqual(notFound);
    expect(await duplicateRow(other, a)).toEqual(notFound);
    expect(await deleteRow(other, a)).toEqual(notFound);
    expect(await deletePart(other, head)).toEqual(notFound);

    expect(await outline(ctx, patternId)).toEqual(["Head: 1 a"]);
  });

  test("ids that aren't ids are not found", async ({ ctx }) => {
    expect(await deleteRow(ctx, "nope")).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await getInstructions(ctx, "nope")).toEqual([]);
  });
});

import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import { partState, rowsDone } from "@/lib/progress";
import { setStitchTerminology } from "@/server/accounts/preferences";
import type { MemberContext } from "@/server/accounts/workspace-context";
import { addPart, addRow } from "@/server/patterns/instructions";
import { createPattern } from "@/server/patterns/patterns";

import { countRow, setBookmark, setRowDone } from "./progress";
import {
  createProject,
  duplicateProject,
  getProject,
  type ProjectDetailsInput,
} from "./projects";

const { store } = createTestFileStore();

const test = base.extend<{ ctx: MemberContext }>({
  ctx: async ({}, provide) => {
    await provide(await addMember(await createWorkspace()));
  },
});

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const details: ProjectDetailsInput = {
  name: "",
  clientName: "",
  dueDate: "",
  agreedPrice: "",
  notes: "",
};

/**
 * A project of a bear: a Body of three rows (7, 6 and 12 stitch tokens)
 * and an Arm made twice, of two rows. Returns the project and its part
 * instances' ids: body, arm1, arm2.
 */
async function bearProject(ctx: MemberContext) {
  const pattern = value(
    await createPattern(ctx, {
      name: "Bear",
      difficulty: "",
      estimatedHours: "",
      overview: "",
      links: [],
    }),
  );
  const parts: [string, string, string[]][] = [
    ["Body", "", ["6 sc in MR", "inc x6", "(sc, inc) x6"]],
    ["Arm", "2", ["5 sc in MR", "sc x5"]],
  ];
  for (const [name, repeatCount, rows] of parts) {
    const part = value(
      await addPart(ctx, { patternId: pattern.id, name, repeatCount }),
    );
    for (const instruction of rows) {
      await addRow(ctx, {
        partId: part.id,
        instruction,
        stitchCount: "",
        note: "",
      });
    }
  }
  const { id } = value(
    await createProject(
      { ...ctx, files: store },
      { ...details, patternId: pattern.id },
    ),
  );
  const [body, arm1, arm2] = (await getProject(ctx, id))!.parts.map(
    (part) => part.id,
  );
  return { id, body, arm1, arm2 };
}

/** A freeform project, without written rows. */
async function blanketProject(ctx: MemberContext) {
  return value(
    await createProject(
      { ...ctx, files: store },
      { ...details, name: "Blanket", patternId: "" },
    ),
  );
}

/** The part instance's state, bookmark and rows done. */
async function progressOf(ctx: MemberContext, projectId: string, id: string) {
  const part = (await getProject(ctx, projectId))!.parts.find(
    (part) => part.id === id,
  )!;
  return {
    state: partState(part.progress),
    bookmark: part.progress.bookmark,
    rowsDone: rowsDone(part.progress, part.rows.length),
  };
}

const tick = (ctx: MemberContext, partId: string, row: number) =>
  setRowDone(ctx, { partId, row, done: true });
const untick = (ctx: MemberContext, partId: string, row: number) =>
  setRowDone(ctx, { partId, row, done: false });

describe("a project's part instances", () => {
  test("start not started, without a bookmark", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    const project = (await getProject(ctx, bear.id))!;
    expect(project.parts.map((part) => partState(part.progress))).toEqual([
      "not_started",
      "not_started",
      "not_started",
    ]);
    expect(project.progress).toEqual({
      parts: 3,
      partsDone: 0,
      rows: 7,
      rowsDone: 0,
    });
  });
});

describe("tapping a stitch", () => {
  test("bookmarks it, so the rows before it are done", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    value(await setBookmark(ctx, { partId: bear.body, row: 1, stitch: 4 }));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "in_progress",
      bookmark: { row: 1, stitch: 4 },
      rowsDone: 1,
    });
  });

  test("moves the bookmark back as well as forward", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 0 }));

    value(await setBookmark(ctx, { partId: bear.body, row: 0, stitch: 3 }));

    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      bookmark: { row: 0, stitch: 3 },
      rowsDone: 0,
    });
  });

  test("leaves the other part instances as they are", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    // Arms before the body: parts may be worked in any order.
    value(await setBookmark(ctx, { partId: bear.arm2, row: 1, stitch: 2 }));

    expect(await progressOf(ctx, bear.id, bear.arm2)).toMatchObject({
      state: "in_progress",
    });
    expect(await progressOf(ctx, bear.id, bear.arm1)).toMatchObject({
      state: "not_started",
    });
    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      state: "not_started",
    });
  });

  test("reopens a done part with the bookmark there", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.arm1, 1));

    value(await setBookmark(ctx, { partId: bear.arm1, row: 1, stitch: 3 }));

    expect(await progressOf(ctx, bear.id, bear.arm1)).toEqual({
      state: "in_progress",
      bookmark: { row: 1, stitch: 3 },
      rowsDone: 1,
    });
  });

  test("refuses a stitch the row doesn't have", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    // The first row is seven stitch tokens, the ring and six sc: 0 to 6.
    expect(
      await setBookmark(ctx, { partId: bear.body, row: 0, stitch: 7 }),
    ).toEqual({ ok: false, error: "stitch-not-found" });
    expect(
      await setBookmark(ctx, { partId: bear.body, row: 0, stitch: -1 }),
    ).toEqual({ ok: false, error: "stitch-not-found" });
    expect(
      await setBookmark(ctx, { partId: bear.body, row: 0, stitch: 1.5 }),
    ).toEqual({ ok: false, error: "stitch-not-found" });
    expect(
      await setBookmark(ctx, { partId: bear.body, row: 3, stitch: 0 }),
    ).toEqual({ ok: false, error: "row-not-found" });
    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      state: "not_started",
    });
  });

  test("counts stitches as the user reads the row", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    // In UK terms `sc` is no stitch: the row "5 sc in MR" is read as its
    // four words.
    value(await setStitchTerminology(ctx, { terminology: "uk" }));

    expect(
      await setBookmark(ctx, { partId: bear.arm1, row: 0, stitch: 4 }),
    ).toEqual({ ok: false, error: "stitch-not-found" });
    value(await setBookmark(ctx, { partId: bear.arm1, row: 0, stitch: 3 }));
  });
});

describe("ticking a row", () => {
  test("puts the bookmark at the end of the row", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    value(await tick(ctx, bear.body, 0));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "in_progress",
      bookmark: { row: 0, stitch: null },
      rowsDone: 1,
    });
  });

  test("ticks every row before it too", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 0, stitch: 2 }));

    value(await tick(ctx, bear.body, 1));

    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      bookmark: { row: 1, stitch: null },
      rowsDone: 2,
    });
  });

  test("leaves a row already done as it is", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 5 }));

    value(await tick(ctx, bear.body, 0));

    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      bookmark: { row: 2, stitch: 5 },
    });
  });

  test("marks the part done at its last row, without a bookmark", async ({
    ctx,
  }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 10 }));

    value(await tick(ctx, bear.body, 2));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "done",
      bookmark: null,
      rowsDone: 3,
    });
  });

  test("refuses a row the part doesn't have", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    expect(await tick(ctx, bear.arm1, 2)).toEqual({
      ok: false,
      error: "row-not-found",
    });
    expect(await tick(ctx, bear.arm1, -1)).toEqual({
      ok: false,
      error: "row-not-found",
    });
  });
});

describe("unticking a row", () => {
  test("puts the bookmark at the end of the row before", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.body, 1));

    value(await untick(ctx, bear.body, 1));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "in_progress",
      bookmark: { row: 0, stitch: null },
      rowsDone: 1,
    });
  });

  test("unticks the rows after it too", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 7 }));

    value(await untick(ctx, bear.body, 1));

    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      bookmark: { row: 0, stitch: null },
      rowsDone: 1,
    });
  });

  test("leaves the part not started at the first row", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.body, 0));

    value(await untick(ctx, bear.body, 0));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "not_started",
      bookmark: null,
      rowsDone: 0,
    });
  });

  test("reopens a done part with a bookmark", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.body, 2));

    value(await untick(ctx, bear.body, 2));

    expect(await progressOf(ctx, bear.id, bear.body)).toEqual({
      state: "in_progress",
      bookmark: { row: 1, stitch: null },
      rowsDone: 2,
    });
  });

  test("leaves a done part not started at the first row", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.arm1, 1));

    value(await untick(ctx, bear.arm1, 0));

    expect(await progressOf(ctx, bear.id, bear.arm1)).toEqual({
      state: "not_started",
      bookmark: null,
      rowsDone: 0,
    });
  });

  test("leaves a row not done as it is", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await setBookmark(ctx, { partId: bear.body, row: 1, stitch: 3 }));

    value(await untick(ctx, bear.body, 1));
    value(await untick(ctx, bear.body, 2));

    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      bookmark: { row: 1, stitch: 3 },
    });
  });
});

describe("a project's progress", () => {
  test("adds up its parts done and rows done", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.arm1, 1));
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 1 }));

    expect((await getProject(ctx, bear.id))!.progress).toEqual({
      parts: 3,
      partsDone: 1,
      rows: 7,
      rowsDone: 4,
    });
  });

  test("leaves out parts without written rows", async ({ ctx }) => {
    const pattern = value(
      await createPattern(ctx, {
        name: "Scarf",
        difficulty: "",
        estimatedHours: "",
        overview: "",
        links: [],
      }),
    );
    const scarf = value(
      await addPart(ctx, {
        patternId: pattern.id,
        name: "Scarf",
        repeatCount: "",
      }),
    );
    await addRow(ctx, {
      partId: scarf.id,
      instruction: "ch 20",
      stitchCount: "",
      note: "",
    });
    await addPart(ctx, {
      patternId: pattern.id,
      name: "Fringe",
      repeatCount: "",
    });
    const { id } = value(
      await createProject(
        { ...ctx, files: store },
        { ...details, patternId: pattern.id },
      ),
    );
    const [part] = (await getProject(ctx, id))!.parts;

    value(await tick(ctx, part.id, 0));

    expect((await getProject(ctx, id))!.progress).toEqual({
      parts: 1,
      partsDone: 1,
      rows: 1,
      rowsDone: 1,
    });
  });

  test("isn't copied to a duplicate", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    value(await tick(ctx, bear.arm1, 1));
    value(await setBookmark(ctx, { partId: bear.body, row: 2, stitch: 1 }));

    const copy = value(
      await duplicateProject({ ...ctx, files: store }, bear.id),
    );

    expect((await getProject(ctx, copy.id))!.progress).toMatchObject({
      partsDone: 0,
      rowsDone: 0,
    });
  });

  test("is only the workspace's to change", async ({ ctx }) => {
    const bear = await bearProject(ctx);
    const stranger = await addMember(await createWorkspace());

    expect(
      await setBookmark(stranger, { partId: bear.body, row: 0, stitch: 0 }),
    ).toEqual({ ok: false, error: "not-found" });
    expect(await tick(stranger, bear.body, 0)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await tick(ctx, "not-an-id", 0)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await progressOf(ctx, bear.id, bear.body)).toMatchObject({
      state: "not_started",
    });
  });
});

describe("the row counter", () => {
  test("counts rows up and down for a project without written rows", async ({
    ctx,
  }) => {
    const { id } = await blanketProject(ctx);

    value(await countRow(ctx, { projectId: id, by: 1 }));
    value(await countRow(ctx, { projectId: id, by: 1 }));
    expect(await countRow(ctx, { projectId: id, by: 1 })).toEqual({
      ok: true,
      value: { rowCounter: 3 },
    });
    value(await countRow(ctx, { projectId: id, by: -1 }));

    expect((await getProject(ctx, id))!.rowCounter).toBe(2);
  });

  test("never goes below 0", async ({ ctx }) => {
    const { id } = await blanketProject(ctx);

    expect(await countRow(ctx, { projectId: id, by: -1 })).toEqual({
      ok: true,
      value: { rowCounter: 0 },
    });
  });

  test("counts only one row at a time", async ({ ctx }) => {
    const { id } = await blanketProject(ctx);

    expect(await countRow(ctx, { projectId: id, by: 5 })).toEqual({
      ok: false,
      error: "invalid-count",
    });
  });

  test("is refused for a project with written rows", async ({ ctx }) => {
    const bear = await bearProject(ctx);

    expect(await countRow(ctx, { projectId: bear.id, by: 1 })).toEqual({
      ok: false,
      error: "has-rows",
    });
  });

  test("is only the workspace's to change", async ({ ctx }) => {
    const { id } = await blanketProject(ctx);
    const stranger = await createWorkspace();

    expect(await countRow(stranger, { projectId: id, by: 1 })).toEqual({
      ok: false,
      error: "not-found",
    });
    expect((await getProject(ctx, id))!.rowCounter).toBe(0);
  });
});

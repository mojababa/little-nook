import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import { createTestFileStore } from "@tests/integration/file-store";

import { createOffer } from "@/server/offers/offers";

import {
  archivePattern,
  createPattern,
  deletePattern,
  getPattern,
  restorePattern,
  updatePattern,
} from "./patterns";

const { store } = createTestFileStore();

const bunny = {
  name: "Sleepy bunny",
  difficulty: "easy",
  estimatedHours: "6.5",
  overview: "A floppy-eared bunny, 20 cm tall.\nGauge: 6 sc = 2 cm.",
  links: [
    { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "Video" },
    { url: "https://example.com/bunny", label: "" },
  ],
};

describe("creating a pattern", () => {
  test("keeps its details, overview and links in order", async ({ ctx }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      name: "Sleepy bunny",
      difficulty: "easy",
      estimatedHours: 6.5,
      overview: "A floppy-eared bunny, 20 cm tall.\nGauge: 6 sc = 2 cm.",
      archived: false,
      links: [
        { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "Video" },
        { url: "https://example.com/bunny", label: "" },
      ],
    });
  });

  test("needs only a name", async ({ ctx }) => {
    const created = await createPattern(ctx, {
      name: "  Granny square  ",
      difficulty: "",
      estimatedHours: " ",
      overview: "",
      links: [],
    });
    if (!created.ok) throw new Error(created.error);

    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      name: "Granny square",
      difficulty: null,
      estimatedHours: null,
      overview: "",
      links: [],
    });
  });

  test("reads hours as typed in the user's language", async ({ ctx }) => {
    const created = await createPattern(ctx, {
      ...bunny,
      estimatedHours: "2,5",
      typedIn: "sr-Latn",
    });
    if (!created.ok) throw new Error(created.error);

    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      estimatedHours: 2.5,
    });
  });

  test("keeps a link typed without https:// as a web address", async ({
    ctx,
  }) => {
    const created = await createPattern(ctx, {
      ...bunny,
      links: [{ url: "youtu.be/dQw4w9WgXcQ", label: " Part 1 " }],
    });
    if (!created.ok) throw new Error(created.error);

    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      links: [{ url: "https://youtu.be/dQw4w9WgXcQ", label: "Part 1" }],
    });
  });

  test.for([
    ["without a name", { name: " " }, { name: "name-required" }],
    [
      "taking no time",
      { estimatedHours: "0" },
      { estimatedHours: "invalid-hours" },
    ],
    [
      "taking a time that isn't a number",
      { estimatedHours: "a day" },
      { estimatedHours: "invalid-hours" },
    ],
    [
      "with a link that isn't a web address",
      { links: [{ url: "javascript:alert(1)", label: "" }] },
      { "linkUrl.0": "invalid-link" },
    ],
  ] as const)("refuses one %s", async ([, change, fieldErrors], { ctx }) => {
    expect(await createPattern(ctx, { ...bunny, ...change })).toEqual({
      ok: false,
      fieldErrors,
    });
  });

  test("refuses an unknown difficulty for the whole form", async ({ ctx }) => {
    expect(await createPattern(ctx, { ...bunny, difficulty: "hard" })).toEqual({
      ok: false,
      error: "invalid-difficulty",
    });
  });

  test("refuses every wrong input at once, each link by its place", async ({
    ctx,
  }) => {
    expect(
      await createPattern(ctx, {
        ...bunny,
        name: "",
        difficulty: "hard",
        estimatedHours: "six",
        links: [
          { url: "https://example.com/bunny", label: "Notes" },
          { url: "", label: "Video" },
          { url: "not a link", label: "" },
        ],
      }),
    ).toEqual({
      ok: false,
      error: "invalid-difficulty",
      fieldErrors: {
        name: "name-required",
        estimatedHours: "invalid-hours",
        "linkUrl.1": "invalid-link",
        "linkUrl.2": "invalid-link",
      },
    });
  });
});

describe("editing a pattern", () => {
  test("changes its details and overview", async ({ ctx }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    const result = await updatePattern(ctx, {
      ...bunny,
      id: created.value.id,
      name: "Wide-awake bunny",
      difficulty: "intermediate",
      estimatedHours: "",
      overview: "Now with a carrot.",
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      name: "Wide-awake bunny",
      difficulty: "intermediate",
      estimatedHours: null,
      overview: "Now with a carrot.",
    });
  });

  test("adds, edits, reorders and removes links", async ({ ctx }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    await updatePattern(ctx, {
      ...bunny,
      id: created.value.id,
      links: [
        { url: "https://example.com/bunny", label: "Written notes" },
        { url: "https://youtu.be/dQw4w9WgXcQ", label: "Ears" },
      ],
    });

    expect(
      (await getPattern(ctx, created.value.id))?.links.map(
        ({ url, label }) => ({ url, label }),
      ),
    ).toEqual([
      { url: "https://example.com/bunny", label: "Written notes" },
      { url: "https://youtu.be/dQw4w9WgXcQ", label: "Ears" },
    ]);
  });

  test("refuses invalid details and keeps the pattern as it was", async ({
    ctx,
  }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    const result = await updatePattern(ctx, {
      ...bunny,
      id: created.value.id,
      name: "Renamed",
      links: [{ url: "not a link", label: "" }],
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { "linkUrl.0": "invalid-link" },
    });
    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      name: "Sleepy bunny",
      links: [{ label: "Video" }, { label: "" }],
    });
  });

  test("another workspace's can't be edited or read", async ({ ctx }) => {
    const other = await createWorkspace();
    const theirs = await createPattern(other, bunny);
    if (!theirs.ok) throw new Error(theirs.error);

    const result = await updatePattern(ctx, {
      ...bunny,
      id: theirs.value.id,
      name: "Mine now",
    });

    expect(result).toEqual({ ok: false, error: "not-found" });
    expect(await getPattern(ctx, theirs.value.id)).toBeUndefined();
    expect(await getPattern(other, theirs.value.id)).toMatchObject({
      name: "Sleepy bunny",
      links: [{ label: "Video" }, { label: "" }],
    });
  });
});

// A pattern that history (a project or offer) refers to can only be
// archived; the rest can be deleted.
describe("archiving and deleting a pattern", () => {
  test("one no history refers to is deleted with its links", async ({
    ctx,
  }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    const result = await deletePattern(
      { ...ctx, files: store },
      created.value.id,
    );

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getPattern(ctx, created.value.id)).toBeUndefined();
  });

  test("one history refers to can't be deleted, only archived", async ({
    ctx,
  }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);
    await createOffer(ctx, {
      name: "Sleepy bunny",
      description: "",
      patternId: created.value.id,
      listedPrice: "",
      hourlyRate: "",
      estimatedHours: "",
    });

    const deleted = await deletePattern(
      { ...ctx, files: store },
      created.value.id,
    );
    const archived = await archivePattern(ctx, created.value.id);

    expect(deleted).toEqual({ ok: false, error: "in-history" });
    expect(archived).toEqual({ ok: true, value: undefined });
    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      archived: true,
      links: [{ label: "Video" }, { label: "" }],
    });
  });

  test("an archived one can be restored", async ({ ctx }) => {
    const created = await createPattern(ctx, bunny);
    if (!created.ok) throw new Error(created.error);
    await archivePattern(ctx, created.value.id);

    const result = await restorePattern(ctx, created.value.id);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getPattern(ctx, created.value.id)).toMatchObject({
      archived: false,
    });
  });

  test("another workspace's can't be deleted or archived", async ({ ctx }) => {
    const other = await createWorkspace();
    const theirs = await createPattern(other, bunny);
    if (!theirs.ok) throw new Error(theirs.error);

    expect(
      await deletePattern({ ...ctx, files: store }, theirs.value.id),
    ).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await archivePattern(ctx, theirs.value.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await getPattern(other, theirs.value.id)).toMatchObject({
      archived: false,
    });
  });
});

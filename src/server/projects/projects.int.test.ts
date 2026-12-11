import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import { createWorkspace, test as base } from "@tests/integration/fixtures";

import { workspaces } from "@/db/schema";
import { fileDownloadUrl, type StorageContext } from "@/server/files/files";
import {
  attachUpload,
  prepareAttachmentUpload,
  removeAttachment,
} from "@/server/patterns/attachments";
import {
  addPart,
  addRow,
  deleteRow,
  updatePart,
} from "@/server/patterns/instructions";
import {
  archivePattern,
  createPattern,
  deletePattern,
  updatePattern,
} from "@/server/patterns/patterns";

import { addPhoto, preparePhotoUpload } from "./photos";
import {
  createProject,
  deleteProject,
  duplicateProject,
  getBoard,
  getProject,
  moveProject,
  updateProjectDetails,
} from "./projects";

const { store, put, get } = createTestFileStore();

const test = base.extend<{ ctx: StorageContext }>({
  ctx: async ({}, provide) => {
    await provide({ ...(await createWorkspace()), files: store });
  },
});

/** A project's details as its form sends them, all blank but `changes`. */
const details = (changes: Partial<Record<string, string>> = {}) => ({
  name: "",
  patternId: "",
  clientName: "",
  dueDate: "",
  agreedPrice: "",
  notes: "",
  ...changes,
});

async function newProject(ctx: StorageContext, changes = {}) {
  const created = await createProject(ctx, details(changes));
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/**
 * A pattern for an amigurumi bunny: a Head made once and an Arm made
 * twice, with an overview, a link and two attachments (a chart and a
 * cover photo).
 */
async function bunnyPattern(ctx: StorageContext) {
  const pattern = {
    name: "Sleepy bunny",
    difficulty: "",
    estimatedHours: "",
    overview: "Soft and round",
    links: [{ url: "https://example.com/video", label: "Video" }],
  };
  const { id } = value(await createPattern(ctx, pattern));
  const head = value(
    await addPart(ctx, { patternId: id, name: "Head", repeatCount: "" }),
  );
  const firstRow = value(
    await addRow(ctx, {
      partId: head.id,
      instruction: "6 sc in MR",
      stitchCount: "6",
      note: "",
    }),
  );
  await addRow(ctx, {
    partId: head.id,
    instruction: "inc x6",
    stitchCount: "12",
    note: "Mark the first stitch",
  });
  const arm = value(
    await addPart(ctx, { patternId: id, name: "Arm", repeatCount: "2" }),
  );
  await addRow(ctx, {
    partId: arm.id,
    instruction: "5 sc in MR",
    stitchCount: "5",
    note: "",
  });
  const chart = await attach(ctx, id, "Chart.pdf", "application/pdf");
  await attach(ctx, id, "Bunny.png", "image/png");
  return { id, pattern, headId: head.id, firstRowId: firstRow.id, chart };
}

async function attach(
  ctx: StorageContext,
  patternId: string,
  name: string,
  contentType: string,
) {
  const body = `bytes of ${name}`;
  const prepared = value(
    await prepareAttachmentUpload(ctx, patternId, {
      name,
      contentType,
      size: body.length,
    }),
  );
  await put(prepared, body);
  return value(await attachUpload(ctx, patternId, { key: prepared.key, name }))
    .id;
}

/** The project's part instances and rows, as text. */
async function instructions(ctx: StorageContext, id: string) {
  const project = await getProject(ctx, id);
  return project?.parts.map(
    (part) =>
      `${part.name}${part.instance ? ` #${part.instance}` : ""}: ${part.rows
        .map((row) => row.instruction)
        .join(" / ")}`,
  );
}

describe("starting a project", () => {
  test("starts freeform work in Wishlist with its details", async ({ ctx }) => {
    const id = await newProject(ctx, {
      name: "  Granny square blanket ",
      clientName: "Ana",
      dueDate: "2027-03-01",
      agreedPrice: "45,50",
      notes: "Pastel colours",
    });

    expect(await getProject(ctx, id)).toMatchObject({
      name: "Granny square blanket",
      status: "wishlist",
      pattern: null,
      clientName: "Ana",
      dueDate: "2027-03-01",
      agreedPrice: 4550,
      notes: "Pastel colours",
      overview: "",
      parts: [],
      links: [],
      attachments: [],
    });
    const board = await getBoard(ctx);
    expect(board.wishlist.map((card) => card.name)).toEqual([
      "Granny square blanket",
    ]);
    expect(board.planned).toEqual([]);
  });

  test("from a pattern, takes its name and a snapshot of its content", async ({
    ctx,
  }) => {
    const bunny = await bunnyPattern(ctx);

    const id = await newProject(ctx, { patternId: bunny.id });

    const project = await getProject(ctx, id);
    expect(project).toMatchObject({
      name: "Sleepy bunny",
      status: "wishlist",
      pattern: { id: bunny.id, name: "Sleepy bunny", archived: false },
      overview: "Soft and round",
      links: [{ url: "https://example.com/video", label: "Video" }],
    });
    expect(project?.parts[0].rows).toEqual([
      expect.objectContaining({
        instruction: "6 sc in MR",
        stitchCount: 6,
        note: "",
      }),
      expect.objectContaining({
        instruction: "inc x6",
        stitchCount: 12,
        note: "Mark the first stitch",
      }),
    ]);
    expect(
      project?.attachments.map(({ name, kind, cover }) => ({
        name,
        kind,
        cover,
      })),
    ).toEqual([
      { name: "Chart.pdf", kind: "pdf", cover: false },
      { name: "Bunny.png", kind: "image", cover: true },
    ]);
  });

  test("expands a repeated part into numbered part instances", async ({
    ctx,
  }) => {
    const bunny = await bunnyPattern(ctx);

    const id = await newProject(ctx, { patternId: bunny.id });

    expect(await instructions(ctx, id)).toEqual([
      "Head: 6 sc in MR / inc x6",
      "Arm #1: 5 sc in MR",
      "Arm #2: 5 sc in MR",
    ]);
  });

  test("a named project keeps its own name", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, {
      patternId: bunny.id,
      name: "Bunny for Mila",
    });
    expect((await getProject(ctx, id))?.name).toBe("Bunny for Mila");
  });
});

describe("the snapshot", () => {
  test("is untouched by later edits to the pattern", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });
    const before = await getProject(ctx, id);

    value(
      await updatePattern(ctx, {
        id: bunny.id,
        ...bunny.pattern,
        name: "Wide-awake bunny",
        overview: "Tall and thin",
        links: [],
      }),
    );
    value(
      await updatePart(ctx, {
        id: bunny.headId,
        name: "Ears",
        repeatCount: "3",
      }),
    );
    value(await deleteRow(ctx, bunny.firstRowId));
    value(await removeAttachment(ctx, bunny.chart));

    const after = await getProject(ctx, id);
    expect(after).toEqual({
      ...before,
      pattern: { id: bunny.id, name: "Wide-awake bunny", archived: false },
    });
  });

  test("keeps its own copies of the attachments", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });
    const [chart] = (await getProject(ctx, id))!.attachments;
    expect(chart.id).not.toBe(bunny.chart);

    value(await removeAttachment(ctx, bunny.chart));

    const member = { ...ctx, userId: crypto.randomUUID() };
    const url = await fileDownloadUrl(member, chart.id, { download: false });
    expect(await (await get(url!)).text()).toBe("bytes of Chart.pdf");
  });

  test("keeps the pattern: it can then only be archived", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });

    expect(await deletePattern(ctx, bunny.id)).toEqual({
      ok: false,
      error: "in-history",
    });
    value(await archivePattern(ctx, bunny.id));
    expect((await getProject(ctx, id))?.pattern).toEqual({
      id: bunny.id,
      name: "Sleepy bunny",
      archived: true,
    });
  });
});

describe("refuses to start a project", () => {
  test("from an archived pattern or another workspace's", async ({ ctx }) => {
    const archived = await bunnyPattern(ctx);
    value(await archivePattern(ctx, archived.id));
    const other = await bunnyPattern({
      ...(await createWorkspace()),
      files: store,
    });

    for (const patternId of [archived.id, other.id, "not-an-id"]) {
      expect(await createProject(ctx, details({ patternId }))).toEqual({
        ok: false,
        error: "pattern-not-found",
      });
    }
    expect(Object.values(await getBoard(ctx)).flat()).toEqual([]);
  });

  test("without a name, or with a due date or price that isn't one: each at once", async ({
    ctx,
  }) => {
    const refused = async (changes: Record<string, string>) =>
      createProject(ctx, details({ name: "Scarf", ...changes }));

    expect(
      await refused({ name: " ", dueDate: "tomorrow", agreedPrice: "free" }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        name: "name-required",
        dueDate: "invalid-due-date",
        agreedPrice: "invalid-price",
      },
    });
    for (const dueDate of ["2027-02-30", "tomorrow"]) {
      expect(await refused({ dueDate })).toEqual({
        ok: false,
        fieldErrors: { dueDate: "invalid-due-date" },
      });
    }
    for (const agreedPrice of ["-5", "12.345", "free"]) {
      expect(await refused({ agreedPrice })).toEqual({
        ok: false,
        fieldErrors: { agreedPrice: "invalid-price" },
      });
    }
    expect(Object.values(await getBoard(ctx)).flat()).toEqual([]);
  });
});

describe("moving a project on the board", () => {
  const statusOf = async (ctx: StorageContext, id: string) =>
    (await getProject(ctx, id))?.status;

  test("follows the planning and making moves", async ({ ctx }) => {
    const id = await newProject(ctx, { name: "Scarf" });

    for (const to of [
      "planned",
      "wishlist",
      "in_progress",
      "paused",
      "in_progress",
      "planned",
      "in_progress",
      "paused",
      "wishlist",
    ]) {
      expect(await moveProject(ctx, { id, to })).toMatchObject({ ok: true });
      expect(await statusOf(ctx, id)).toBe(to);
    }
  });

  test("refuses moves the state machine doesn't allow", async ({ ctx }) => {
    const id = await newProject(ctx, { name: "Scarf" });

    // Paused and Done are only reached once work has started; Sold only
    // from Done.
    for (const to of ["paused", "done", "sold"]) {
      expect(await moveProject(ctx, { id, to })).toEqual({
        ok: false,
        error: "move-not-allowed",
      });
    }
    // Dropped back in its own column: nothing changes.
    expect(await moveProject(ctx, { id, to: "wishlist" })).toEqual({
      ok: true,
      value: { moved: true, shortfalls: [] },
    });
    expect(await moveProject(ctx, { id, to: "finished" })).toEqual({
      ok: false,
      error: "invalid-status",
    });
    expect(await statusOf(ctx, id)).toBe("wishlist");
  });

  test("puts the latest moved card first in its column", async ({ ctx }) => {
    const scarf = await newProject(ctx, { name: "Scarf" });
    const hat = await newProject(ctx, { name: "Hat" });
    await moveProject(ctx, { id: hat, to: "planned" });
    await moveProject(ctx, { id: scarf, to: "planned" });

    expect((await getBoard(ctx)).planned.map((card) => card.name)).toEqual([
      "Scarf",
      "Hat",
    ]);
  });

  test("shows the pattern's cover on a card until the project has a cover photo", async ({
    ctx,
  }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });
    await newProject(ctx, { name: "Scarf" });
    const covers = async () =>
      (await getBoard(ctx)).wishlist.map(({ name, coverId }) => [
        name,
        coverId,
      ]);
    const patternCover = (await getProject(ctx, id))!.attachments.find(
      ({ cover }) => cover,
    )!;

    expect(await covers()).toEqual([
      ["Scarf", null],
      ["Sleepy bunny", patternCover.id],
    ]);

    const body = "jpeg bytes";
    const prepared = value(
      await preparePhotoUpload(ctx, id, {
        name: "Finished.jpg",
        contentType: "image/jpeg",
        size: body.length,
      }),
    );
    await put(prepared, body);
    const photo = value(
      await addPhoto(ctx, id, { key: prepared.key, name: "Finished.jpg" }),
    );
    expect(await covers()).toEqual([
      ["Scarf", null],
      ["Sleepy bunny", photo.id],
    ]);
  });

  test("only moves the workspace's own projects", async ({ ctx }) => {
    const theirs = await newProject(
      {
        ...(await createWorkspace()),
        files: store,
      },
      { name: "Scarf" },
    );

    expect(await moveProject(ctx, { id: theirs, to: "planned" })).toEqual({
      ok: false,
      error: "not-found",
    });
  });
});

describe("a project's details", () => {
  test("are edited, and cleared, on their own", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });

    expect(
      await updateProjectDetails(ctx, {
        id,
        ...details({
          name: "Bunny for Mila",
          clientName: "Mila",
          dueDate: "2027-01-15",
          agreedPrice: "1250,5",
          notes: "Blue eyes instead of black",
        }),
        typedIn: "sr-Latn",
      }),
    ).toEqual({ ok: true });
    expect(await getProject(ctx, id)).toMatchObject({
      name: "Bunny for Mila",
      clientName: "Mila",
      dueDate: "2027-01-15",
      agreedPrice: 125050,
      notes: "Blue eyes instead of black",
      overview: "Soft and round",
    });
    expect(await instructions(ctx, id)).toHaveLength(3);

    value(
      await updateProjectDetails(ctx, {
        id,
        ...details({ name: "Bunny for Mila" }),
      }),
    );
    expect(await getProject(ctx, id)).toMatchObject({
      clientName: "",
      dueDate: null,
      agreedPrice: null,
      notes: "",
    });
  });

  test("keep a name and valid values", async ({ ctx }) => {
    const id = await newProject(ctx, { name: "Scarf" });
    const edit = (changes: Record<string, string>) =>
      updateProjectDetails(ctx, {
        id,
        ...details({ name: "Scarf", ...changes }),
      });

    expect(
      await edit({ name: "", dueDate: "15.01.2027", agreedPrice: "-1" }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        name: "name-required",
        dueDate: "invalid-due-date",
        agreedPrice: "invalid-price",
      },
    });
    expect(await edit({ dueDate: "15.01.2027" })).toEqual({
      ok: false,
      fieldErrors: { dueDate: "invalid-due-date" },
    });
    expect((await getProject(ctx, id))?.name).toBe("Scarf");
  });

  test("of another workspace's project aren't found", async ({ ctx }) => {
    const theirs = await newProject(
      { ...(await createWorkspace()), files: store },
      { name: "Scarf" },
    );
    expect(
      await updateProjectDetails(ctx, {
        id: theirs,
        ...details({ name: "Mine" }),
      }),
    ).toEqual({ ok: false, error: "not-found" });
    expect(await getProject(ctx, theirs)).toBeUndefined();
  });
});

describe("duplicating a project", () => {
  test("copies it all into a new project in Planned", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, {
      patternId: bunny.id,
      clientName: "Mila",
      dueDate: "2027-01-15",
      agreedPrice: "30",
      notes: "Blue eyes",
    });
    value(await moveProject(ctx, { id, to: "in_progress" }));

    const copy = value(await duplicateProject(ctx, id)).id;

    const original = (await getProject(ctx, id))!;
    const duplicate = (await getProject(ctx, copy))!;
    const withoutIds = (project: typeof original) => ({
      ...project,
      id: undefined,
      status: undefined,
      parts: project.parts.map((part) => ({
        ...part,
        id: undefined,
        rows: part.rows.map((row) => ({ ...row, id: undefined })),
      })),
      links: project.links.map((link) => ({ ...link, id: undefined })),
      attachments: project.attachments.map((file) => ({
        ...file,
        id: undefined,
      })),
    });
    expect(withoutIds(duplicate)).toEqual(withoutIds(original));
    expect(duplicate.status).toBe("planned");
    expect(original.status).toBe("in_progress");
    expect(await instructions(ctx, copy)).toEqual([
      "Head: 6 sc in MR / inc x6",
      "Arm #1: 5 sc in MR",
      "Arm #2: 5 sc in MR",
    ]);
  });

  test("of a Wishlist project stays in Wishlist", async ({ ctx }) => {
    const id = await newProject(ctx, { name: "Scarf" });
    const copy = value(await duplicateProject(ctx, id)).id;
    expect((await getProject(ctx, copy))?.status).toBe("wishlist");
    expect((await getBoard(ctx)).wishlist).toHaveLength(2);
  });

  test("gives the copy files of its own", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });
    const copy = value(await duplicateProject(ctx, id)).id;

    value(await deleteProject(ctx, id));

    const [chart] = (await getProject(ctx, copy))!.attachments;
    const member = { ...ctx, userId: crypto.randomUUID() };
    const url = await fileDownloadUrl(member, chart.id, { download: false });
    expect(await (await get(url!)).text()).toBe("bytes of Chart.pdf");
  });

  test("of another workspace's project isn't found", async ({ ctx }) => {
    const theirs = await newProject(
      { ...(await createWorkspace()), files: store },
      { name: "Scarf" },
    );
    expect(await duplicateProject(ctx, theirs)).toEqual({
      ok: false,
      error: "not-found",
    });
  });
});

describe("deleting a project", () => {
  test("removes it with its snapshot and files", async ({ ctx }) => {
    const bunny = await bunnyPattern(ctx);
    const id = await newProject(ctx, { patternId: bunny.id });
    const [chart] = (await getProject(ctx, id))!.attachments;

    expect(await deleteProject(ctx, id)).toEqual({ ok: true });

    expect(await getProject(ctx, id)).toBeUndefined();
    expect(Object.values(await getBoard(ctx)).flat()).toEqual([]);
    const member = { ...ctx, userId: crypto.randomUUID() };
    expect(
      await fileDownloadUrl(member, chart.id, { download: false }),
    ).toBeUndefined();
    // Nothing refers to the pattern any more.
    expect(await deletePattern(ctx, bunny.id)).toEqual({ ok: true });
  });

  test("of another workspace's project isn't found", async ({ ctx }) => {
    const theirs = await newProject(
      { ...(await createWorkspace()), files: store },
      { name: "Scarf" },
    );
    expect(await deleteProject(ctx, theirs)).toEqual({
      ok: false,
      error: "not-found",
    });
  });
});

test("projects go with their workspace, pattern and all", async ({ ctx }) => {
  const bunny = await bunnyPattern(ctx);
  const id = await newProject(ctx, { patternId: bunny.id });

  await ctx.db.delete(workspaces).where(eq(workspaces.id, ctx.workspaceId));

  expect(await getProject(ctx, id)).toBeUndefined();
});

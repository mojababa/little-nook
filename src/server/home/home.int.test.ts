import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { ProjectStatus } from "@/lib/projects";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { StorageContext } from "@/server/files/files";
import { createCategory } from "@/server/inventory/categories";
import { archiveItem, createItem } from "@/server/inventory/items";
import { recordCount } from "@/server/ledger/transactions";
import { markAllNotificationsRead } from "@/server/notifications/notifications";
import { addPart, addRow } from "@/server/patterns/instructions";
import { archivePattern, createPattern } from "@/server/patterns/patterns";
import { setBookmark, setRowDone } from "@/server/projects/progress";
import {
  createProject,
  getProject,
  moveProject,
} from "@/server/projects/projects";
import { startTimer, stopTimer } from "@/server/projects/work-sessions";

import { getHome } from "./home";

const { store } = createTestFileStore();

const test = base.extend<{ maker: StorageContext & MemberContext }>({
  maker: async ({}, provide) => {
    const ctx = { ...(await createWorkspace()), files: store };
    await provide({ ...(await addMember(ctx)), files: store });
  },
});

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/**
 * A yarn named `name` without variations, in a category of its own whose
 * default low-stock threshold is `threshold`.
 */
async function yarn(ctx: MemberContext, name = "Cotton Gold", threshold = "") {
  const category = value(
    await createCategory(ctx, {
      name: `Yarn: ${name}`,
      fields: [],
      defaultLowStockThreshold: threshold,
    }),
  );
  const item = value(
    await createItem(ctx, {
      categoryId: category.id,
      name,
      unit: "skein",
    }),
  );
  return { itemId: item.id, variantId: item.variantId };
}

/** A pattern without written rows. */
async function pattern(ctx: MemberContext, name = "Bear") {
  return value(
    await createPattern(ctx, {
      name,
      difficulty: "",
      estimatedHours: "",
      overview: "",
      links: [],
    }),
  );
}

/**
 * A pattern of a bear with written rows: a Body of three rows and an Arm
 * made twice, of two rows.
 */
async function bearPattern(ctx: MemberContext) {
  const { id } = await pattern(ctx, "Bear");
  const parts: [string, string, string[]][] = [
    ["Body", "", ["6 sc in MR", "inc x6", "(sc, inc) x6"]],
    ["Arm", "2", ["5 sc in MR", "sc x5"]],
  ];
  for (const [name, repeatCount, rows] of parts) {
    const part = value(
      await addPart(ctx, { patternId: id, name, repeatCount }),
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
  return id;
}

/**
 * A project named `name`, from the pattern `patternId` (or freeform),
 * moved to `status`; due on `dueDate`, for a client order. Returns its id
 * and its part instances' ids, in order.
 */
async function project(
  ctx: StorageContext & MemberContext,
  {
    name,
    patternId = "",
    status = "in_progress",
    dueDate = "",
  }: {
    name: string;
    patternId?: string;
    status?: Exclude<ProjectStatus, "sold">;
    dueDate?: string;
  },
) {
  const { id } = value(
    await createProject(ctx, {
      name,
      patternId,
      clientName: dueDate ? "Ana" : "",
      dueDate,
      agreedPrice: "",
      notes: "",
    }),
  );
  const path: Record<typeof status, ProjectStatus[]> = {
    wishlist: [],
    planned: ["planned"],
    in_progress: ["in_progress"],
    paused: ["in_progress", "paused"],
    done: ["in_progress", "done"],
  };
  for (const to of path[status]) {
    const moved = value(await moveProject(ctx, { id, to, used: [] }));
    if (!moved.moved) throw new Error(`${to} needs confirming`);
  }
  const parts = (await getProject(ctx, id))!.parts.map((part) => part.id);
  return { id, parts };
}

describe("Home", () => {
  test("a new workspace's home has nothing on it, and nothing set up", async ({
    maker,
  }) => {
    expect(await getHome(maker)).toEqual({
      timer: null,
      inProgress: [],
      dueSoon: [],
      lowStock: [],
      bookmarks: [],
      setUp: { inventory: false, patterns: false },
    });
  });

  test("shows the member's running timer", async ({ maker }) => {
    const blanket = await project(maker, { name: "Blanket" });
    value(await startTimer(maker, blanket.id));

    expect((await getHome(maker)).timer).toMatchObject({
      projectId: blanket.id,
      projectName: "Blanket",
    });

    value(await stopTimer(maker));

    expect((await getHome(maker)).timer).toBeNull();
  });

  test("lists the projects in progress, the latest started first, with their progress", async ({
    maker,
  }) => {
    const patternId = await bearPattern(maker);
    const bear = await project(maker, { name: "Bear", patternId });
    value(
      await setRowDone(maker, { partId: bear.parts[0], row: 0, done: true }),
    );
    const blanket = await project(maker, { name: "Blanket" });
    await project(maker, { name: "Hat", status: "wishlist" });
    await project(maker, { name: "Scarf", status: "paused" });
    await project(maker, { name: "Mittens", status: "done" });

    expect((await getHome(maker)).inProgress).toEqual([
      {
        id: blanket.id,
        name: "Blanket",
        progress: { parts: 0, partsDone: 0, rows: 0, rowsDone: 0 },
      },
      {
        id: bear.id,
        name: "Bear",
        progress: { parts: 3, partsDone: 0, rows: 7, rowsDone: 1 },
      },
    ]);
  });

  test("lists the client orders due within three days or overdue, the soonest first", async ({
    maker,
  }) => {
    const soon = await project(maker, {
      name: "Bunny",
      dueDate: "2031-03-13",
    });
    const overdue = await project(maker, {
      name: "Owl",
      status: "planned",
      dueDate: "2031-03-01",
    });
    await project(maker, { name: "Later", dueDate: "2031-03-14" });
    await project(maker, {
      name: "Paused",
      status: "paused",
      dueDate: "2031-03-11",
    });
    await project(maker, {
      name: "Wished",
      status: "wishlist",
      dueDate: "2031-03-11",
    });
    await project(maker, { name: "Undated" });

    const home = await getHome(maker, new Date(2031, 2, 10, 12));

    expect(home.dueSoon).toEqual([
      {
        id: overdue.id,
        name: "Owl",
        clientName: "Ana",
        dueDate: "2031-03-01",
        overdue: true,
      },
      {
        id: soon.id,
        name: "Bunny",
        clientName: "Ana",
        dueDate: "2031-03-13",
        overdue: false,
      },
    ]);
  });

  test("lists the variants running low, read or not", async ({ maker }) => {
    const low = await yarn(maker, "Cotton Gold", "2");
    const plenty = await yarn(maker, "Baby Wool", "2");
    value(
      await recordCount(maker, { ...low, counted: "1", date: "2031-03-01" }),
    );
    value(
      await recordCount(maker, { ...plenty, counted: "5", date: "2031-03-01" }),
    );
    await markAllNotificationsRead(maker);

    expect((await getHome(maker)).lowStock).toEqual([
      {
        id: low.variantId,
        name: "",
        itemId: low.itemId,
        itemName: "Cotton Gold",
        unit: "skein",
        available: 1,
        threshold: 2,
      },
    ]);
  });

  test("lists the bookmarks to continue from, in projects in progress, then paused ones", async ({
    maker,
  }) => {
    const patternId = await bearPattern(maker);
    const paused = await project(maker, { name: "Old bear", patternId });
    value(
      await setBookmark(maker, { partId: paused.parts[0], row: 0, stitch: 1 }),
    );
    const finished = await project(maker, { name: "Done bear", patternId });
    value(
      await setBookmark(maker, {
        partId: finished.parts[0],
        row: 0,
        stitch: 1,
      }),
    );
    value(await moveProject(maker, { id: finished.id, to: "done", used: [] }));
    const bear = await project(maker, { name: "Bear", patternId });
    const [body, arm1, arm2] = bear.parts;
    value(await setBookmark(maker, { partId: body, row: 1, stitch: 2 }));
    value(await setRowDone(maker, { partId: arm1, row: 0, done: true }));
    // Done parts have no bookmark left.
    value(await setRowDone(maker, { partId: arm2, row: 1, done: true }));
    const bunny = await project(maker, { name: "Bunny", patternId });
    value(
      await setBookmark(maker, { partId: bunny.parts[2], row: 1, stitch: 0 }),
    );
    // Paused last, yet listed after the projects still in progress.
    value(await moveProject(maker, { id: paused.id, to: "paused" }));

    expect((await getHome(maker)).bookmarks).toEqual([
      {
        projectId: bunny.id,
        projectName: "Bunny",
        partId: bunny.parts[2],
        partName: "Arm",
        instance: 2,
        bookmark: { row: 1, stitch: 0 },
      },
      {
        projectId: bear.id,
        projectName: "Bear",
        partId: body,
        partName: "Body",
        instance: null,
        bookmark: { row: 1, stitch: 2 },
      },
      {
        projectId: bear.id,
        projectName: "Bear",
        partId: arm1,
        partName: "Arm",
        instance: 1,
        bookmark: { row: 0, stitch: null },
      },
      {
        projectId: paused.id,
        projectName: "Old bear",
        partId: paused.parts[0],
        partName: "Body",
        instance: null,
        bookmark: { row: 0, stitch: 1 },
      },
    ]);
  });

  test("shows nothing of another workspace", async ({ maker }) => {
    const other = {
      ...(await addMember(await createWorkspace())),
      files: store,
    };
    const patternId = await bearPattern(other);
    const bear = await project(other, {
      name: "Bear",
      patternId,
      dueDate: "2031-03-11",
    });
    value(
      await setBookmark(other, { partId: bear.parts[0], row: 0, stitch: 0 }),
    );
    const low = await yarn(other, "Cotton Gold", "2");
    value(
      await recordCount(other, { ...low, counted: "1", date: "2031-03-01" }),
    );

    expect(await getHome(maker, new Date(2031, 2, 10, 12))).toEqual({
      timer: null,
      inProgress: [],
      dueSoon: [],
      lowStock: [],
      bookmarks: [],
      setUp: { inventory: false, patterns: false },
    });
  });

  test("says what is set up once there is inventory and a pattern", async ({
    maker,
  }) => {
    await yarn(maker);
    await pattern(maker);

    expect((await getHome(maker)).setUp).toEqual({
      inventory: true,
      patterns: true,
    });
  });

  test("archived inventory and patterns don't count as set up", async ({
    maker,
  }) => {
    const { itemId } = await yarn(maker);
    const { id } = await pattern(maker);
    await archiveItem(maker, itemId);
    await archivePattern(maker, id);

    expect((await getHome(maker)).setUp).toEqual({
      inventory: false,
      patterns: false,
    });
  });
});

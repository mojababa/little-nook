import { afterEach, beforeEach, describe, expect, vi } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";
import type { StorageContext } from "@/server/files/files";
import {
  createProject,
  deleteProject,
  duplicateProject,
  moveProject,
  updateProjectDetails,
} from "@/server/projects/projects";

import { refreshDueSoonNotifications } from "./due-soon";
import {
  listNotifications,
  markNotificationRead,
  unreadNotificationCount,
} from "./notifications";

// The daily job sweeps every workspace in the test database, so its clock
// is set years ahead of the dates other test files use.

const { store } = createTestFileStore();

const test = base.extend<{ maker: StorageContext & MemberContext }>({
  maker: async ({}, provide) => {
    const ctx = { ...(await createWorkspace()), files: store };
    await provide({ ...(await addMember(ctx)), files: store });
  },
});

/** The daily job, run at noon on `day` (YYYY-MM-DD). */
const runDailyJob = (ctx: StorageContext, day: string) =>
  refreshDueSoonNotifications(ctx.db, new Date(`${day}T12:00:00Z`));

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** The details of the client order below, as its form sends them. */
const details = {
  name: "Sleepy bunny",
  clientName: "Ana",
  dueDate: "",
  agreedPrice: "",
  notes: "",
};

/** A client order for Ana due on `dueDate`, moved to `status`. */
async function clientOrder(
  ctx: StorageContext,
  dueDate: string,
  status: "wishlist" | "planned" | "in_progress" = "planned",
) {
  const { id } = value(
    await createProject(ctx, { ...details, patternId: "", dueDate }),
  );
  if (status !== "wishlist") value(await moveProject(ctx, { id, to: status }));
  return id;
}

/** The projects the workspace is told are due soon. */
async function dueSoon(ctx: MemberContext) {
  const listed = await listNotifications(ctx);
  return listed.flatMap((notification) =>
    notification.kind === "due-soon" ? [notification.project.id] : [],
  );
}

describe("due-soon notifications", () => {
  test("are raised by the daily job for client orders due within 3 days", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-13");

    await runDailyJob(ctx, "2030-06-10");

    const [notification] = await listNotifications(ctx);
    expect(notification).toMatchObject({
      kind: "due-soon",
      read: false,
      project: {
        id,
        name: "Sleepy bunny",
        clientName: "Ana",
        dueDate: "2030-06-13",
      },
    });
    expect(await unreadNotificationCount(ctx)).toBe(1);
    expect(await markNotificationRead(ctx, notification.id)).toEqual({
      ok: true,
      value: { projectId: id },
    });
    expect(await dueSoon(ctx)).toEqual([id]);
  });

  test("are raised once per project, however often the job runs", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-13", "in_progress");

    await runDailyJob(ctx, "2030-06-10");
    await runDailyJob(ctx, "2030-06-10");
    await runDailyJob(ctx, "2030-06-11");
    await runDailyJob(ctx, "2030-06-14");

    expect(await dueSoon(ctx)).toEqual([id]);
    expect(await unreadNotificationCount(ctx)).toBe(1);
  });

  test("count days from today: due in 3 days or overdue, not in 4", async ({
    maker: ctx,
  }) => {
    const inThree = await clientOrder(ctx, "2030-06-13");
    const overdue = await clientOrder(ctx, "2030-06-01");
    await clientOrder(ctx, "2030-06-14");

    await runDailyJob(ctx, "2030-06-10");

    expect((await dueSoon(ctx)).toSorted()).toEqual(
      [inThree, overdue].toSorted(),
    );
  });

  test("are only raised for Planned and In progress projects", async ({
    maker: ctx,
  }) => {
    await clientOrder(ctx, "2030-06-11", "wishlist");
    const paused = await clientOrder(ctx, "2030-06-11", "in_progress");
    value(await moveProject(ctx, { id: paused, to: "paused" }));

    await runDailyJob(ctx, "2030-06-10");

    expect(await dueSoon(ctx)).toEqual([]);
  });
});

describe("due-soon notifications follow project changes at once", () => {
  // Changes are evaluated on the day they're made.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-06-10T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("are raised when a project due soon is planned", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-12", "wishlist");
    expect(await dueSoon(ctx)).toEqual([]);

    value(await moveProject(ctx, { id, to: "planned" }));

    expect(await dueSoon(ctx)).toEqual([id]);
  });

  test("resolve once the project moves on from In progress", async ({
    maker: ctx,
  }) => {
    const paused = await clientOrder(ctx, "2030-06-12", "in_progress");
    const done = await clientOrder(ctx, "2030-06-12", "in_progress");
    const shelved = await clientOrder(ctx, "2030-06-12", "planned");
    expect(await unreadNotificationCount(ctx)).toBe(3);

    value(await moveProject(ctx, { id: paused, to: "paused" }));
    value(await moveProject(ctx, { id: done, to: "done", used: [] }));
    value(await moveProject(ctx, { id: shelved, to: "wishlist" }));

    expect(await dueSoon(ctx)).toEqual([]);
    expect(await unreadNotificationCount(ctx)).toBe(0);
  });

  test("resolve when the due date moves further off", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-12");

    value(
      await updateProjectDetails(ctx, {
        ...details,
        id,
        dueDate: "2030-06-20",
      }),
    );
    expect(await dueSoon(ctx)).toEqual([]);

    value(await updateProjectDetails(ctx, { ...details, id, dueDate: "" }));
    await runDailyJob(ctx, "2030-06-19");
    expect(await dueSoon(ctx)).toEqual([]);
  });

  test("are raised anew, unread, for a new due date that is near too", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-12");
    const [first] = await listNotifications(ctx);
    value(await markNotificationRead(ctx, first.id));

    value(
      await updateProjectDetails(ctx, {
        ...details,
        id,
        dueDate: "2030-06-13",
      }),
    );

    const listed = await listNotifications(ctx);
    expect(listed).toMatchObject([
      { kind: "due-soon", read: false, project: { id, dueDate: "2030-06-13" } },
    ]);
    expect(listed[0].id).not.toBe(first.id);
  });

  test("stay as they are while the details change but the due date", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-12");
    const [first] = await listNotifications(ctx);

    value(
      await updateProjectDetails(ctx, {
        ...details,
        id,
        name: "Sleepy bunny, blue",
        dueDate: "2030-06-12",
      }),
    );

    expect(await listNotifications(ctx)).toMatchObject([
      { id: first.id, project: { name: "Sleepy bunny, blue" } },
    ]);
  });

  test("are raised for a duplicate of a project due soon", async ({
    maker: ctx,
  }) => {
    const id = await clientOrder(ctx, "2030-06-12", "in_progress");

    const copy = value(await duplicateProject(ctx, id));

    expect((await dueSoon(ctx)).toSorted()).toEqual([id, copy.id].toSorted());
  });

  test("go with their project", async ({ maker: ctx }) => {
    const id = await clientOrder(ctx, "2030-06-12");

    value(await deleteProject(ctx, id));

    expect(await dueSoon(ctx)).toEqual([]);
  });
});

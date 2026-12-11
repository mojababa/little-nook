import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";

import { createProject, deleteProject, duplicateProject } from "./projects";
import {
  addWorkSession,
  deleteWorkSession,
  getWorkTime,
  runningTimer,
  startTimer,
  stopTimer,
  updateWorkSession,
} from "./work-sessions";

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

/** A freeform project named `name`; returns its id. */
async function project(ctx: MemberContext, name: string) {
  const { id } = value(
    await createProject(
      { ...ctx, files: store },
      {
        name,
        patternId: "",
        clientName: "",
        dueDate: "",
        agreedPrice: "",
        notes: "",
      },
    ),
  );
  return id;
}

describe("starting the timer", () => {
  test("opens a running work session on the project", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    const before = Date.now();

    value(await startTimer(ctx, bunny));

    const running = await runningTimer(ctx);
    expect(running).toMatchObject({ projectId: bunny, projectName: "Bunny" });
    expect(running!.startedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const { sessions } = (await getWorkTime(ctx, bunny))!;
    expect(sessions).toEqual([
      { id: expect.any(String), startedAt: running!.startedAt, endedAt: null },
    ]);
  });

  test("on another project stops the running one, as it starts", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    const bear = await project(ctx, "Bear");
    value(await startTimer(ctx, bunny));

    value(await startTimer(ctx, bear));

    const [stopped] = (await getWorkTime(ctx, bunny))!.sessions;
    const [started] = (await getWorkTime(ctx, bear))!.sessions;
    expect(started.endedAt).toBeNull();
    expect(stopped.endedAt).toEqual(started.startedAt);
    expect(await runningTimer(ctx)).toMatchObject({ projectName: "Bear" });
  });

  test("again on its own project keeps it running", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));

    value(await startTimer(ctx, bunny));

    const { sessions } = (await getWorkTime(ctx, bunny))!;
    expect(sessions).toEqual([expect.objectContaining({ endedAt: null })]);
  });

  test("started at once from two devices leaves one running", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    const bear = await project(ctx, "Bear");

    const results = await Promise.all([
      startTimer(ctx, bunny),
      startTimer(ctx, bear),
    ]);

    expect(results.every((result) => result.ok)).toBe(true);
    const sessions = [
      ...(await getWorkTime(ctx, bunny))!.sessions,
      ...(await getWorkTime(ctx, bear))!.sessions,
    ];
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => !session.endedAt)).toHaveLength(1);
  });

  test("shows in the member's other workspaces, as their one timer", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));

    const elsewhere = { ...(await createWorkspace()), userId: ctx.userId };
    const running = await runningTimer({ ...ctx, ...elsewhere });

    expect(running).toMatchObject({ projectId: bunny, projectName: "Bunny" });
  });

  test("leaves other members' timers running", async ({ ctx }) => {
    const partner = await addMember(ctx);
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(partner, bunny));

    value(await startTimer(ctx, bunny));

    const { sessions } = (await getWorkTime(ctx, bunny))!;
    expect(sessions.map((session) => session.endedAt)).toEqual([null, null]);
  });

  test("on another workspace's project is refused", async ({ ctx }) => {
    const other = await addMember(await createWorkspace());
    const theirs = await project(other, "Theirs");

    expect(await startTimer(ctx, theirs)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await runningTimer(ctx)).toBeNull();
  });
});

describe("stopping the timer", () => {
  test("ends its work session, so nothing runs", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));

    value(await stopTimer(ctx));

    const [session] = (await getWorkTime(ctx, bunny))!.sessions;
    expect(session.endedAt!.getTime()).toBeGreaterThanOrEqual(
      session.startedAt.getTime(),
    );
    expect(await runningTimer(ctx)).toBeNull();
  });

  test("is refused when no timer runs", async ({ ctx }) => {
    expect(await stopTimer(ctx)).toEqual({ ok: false, error: "not-running" });
  });
});

/** An instant on 2 November 2026, at `time` UTC (HH:MM). */
const nov2 = (time: string) => `2026-11-02T${time}:00.000Z`;

describe("adding a work session by hand", () => {
  test("counts it towards the project's total", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");

    value(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: nov2("09:00"),
        endedAt: nov2("10:00"),
      }),
    );
    value(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: nov2("14:15"),
        endedAt: nov2("14:45"),
      }),
    );

    const time = (await getWorkTime(ctx, bunny))!;
    expect(time.totalMs).toBe(90 * 60_000);
    expect(time.sessions).toEqual([
      {
        id: expect.any(String),
        startedAt: new Date(nov2("14:15")),
        endedAt: new Date(nov2("14:45")),
      },
      {
        id: expect.any(String),
        startedAt: new Date(nov2("09:00")),
        endedAt: new Date(nov2("10:00")),
      },
    ]);
  });

  test("is refused when it doesn't end after it starts", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");

    for (const endedAt of [nov2("09:00"), nov2("08:00")]) {
      expect(
        await addWorkSession(ctx, {
          projectId: bunny,
          startedAt: nov2("09:00"),
          endedAt,
        }),
      ).toEqual({ ok: false, fieldErrors: { endedAt: "ends-before-start" } });
    }
    expect((await getWorkTime(ctx, bunny))!.sessions).toEqual([]);
  });

  test("is refused when it ends, or starts too, in the future", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: fromNow(0),
        endedAt: fromNow(3_600_000),
      }),
    ).toEqual({ ok: false, fieldErrors: { endedAt: "in-future" } });
    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: fromNow(3_600_000),
        endedAt: fromNow(7_200_000),
      }),
    ).toEqual({
      ok: false,
      fieldErrors: { startedAt: "in-future", endedAt: "in-future" },
    });
  });

  test("is refused without an end", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");

    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: nov2("09:00"),
        endedAt: "",
      }),
    ).toEqual({ ok: false, fieldErrors: { endedAt: "end-required" } });
  });

  test("may end up to a minute ahead, for a device clock running fast", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");

    value(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: new Date(Date.now() - 3_600_000).toISOString(),
        endedAt: new Date(Date.now() + 30_000).toISOString(),
      }),
    );
  });

  test("is refused when a time isn't one", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");

    for (const startedAt of [
      "",
      "yesterday",
      "2026-11-02T09:00",
      "2026-13-02T09:00:00Z",
    ]) {
      expect(
        await addWorkSession(ctx, {
          projectId: bunny,
          startedAt,
          endedAt: nov2("10:00"),
        }),
      ).toEqual({ ok: false, fieldErrors: { startedAt: "invalid-time" } });
    }
    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: nov2("09:00"),
        endedAt: "later",
      }),
    ).toEqual({ ok: false, fieldErrors: { endedAt: "invalid-time" } });
    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: "now",
        endedAt: "later",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: { startedAt: "invalid-time", endedAt: "invalid-time" },
    });
  });

  test("is refused when it overlaps another of the member's sessions, on any project", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    const bear = await project(ctx, "Bear");
    value(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: nov2("09:00"),
        endedAt: nov2("10:00"),
      }),
    );

    for (const [startedAt, endedAt] of [
      [nov2("09:30"), nov2("10:30")],
      [nov2("08:30"), nov2("09:01")],
      [nov2("09:10"), nov2("09:20")],
      [nov2("08:00"), nov2("11:00")],
    ]) {
      expect(
        await addWorkSession(ctx, { projectId: bear, startedAt, endedAt }),
      ).toEqual({ ok: false, error: "overlaps" });
    }
    // Back to back is fine.
    value(
      await addWorkSession(ctx, {
        projectId: bear,
        startedAt: nov2("10:00"),
        endedAt: nov2("11:00"),
      }),
    );
  });

  test("is refused when it overlaps the running timer", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));
    const started = (await runningTimer(ctx))!.startedAt;
    // Let the timer run a moment, to end the session inside it.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(
      await addWorkSession(ctx, {
        projectId: bunny,
        startedAt: new Date(started.getTime() - 60_000).toISOString(),
        endedAt: new Date(started.getTime() + 10).toISOString(),
      }),
    ).toEqual({ ok: false, error: "overlaps" });
  });

  test("may overlap other members' sessions", async ({ ctx }) => {
    const partner = await addMember(ctx);
    const bunny = await project(ctx, "Bunny");
    const session = {
      projectId: bunny,
      startedAt: nov2("09:00"),
      endedAt: nov2("10:00"),
    };
    value(await addWorkSession(partner, session));

    value(await addWorkSession(ctx, session));

    expect((await getWorkTime(ctx, bunny))!.totalMs).toBe(120 * 60_000);
  });

  test("on another workspace's project is refused", async ({ ctx }) => {
    const other = await addMember(await createWorkspace());
    const theirs = await project(other, "Theirs");

    expect(
      await addWorkSession(ctx, {
        projectId: theirs,
        startedAt: nov2("09:00"),
        endedAt: nov2("10:00"),
      }),
    ).toEqual({ ok: false, error: "not-found" });
    expect((await getWorkTime(other, theirs))!.sessions).toEqual([]);
  });
});

/** Adds a session on the project from `start` to `end` on 2 November. */
async function worked(
  ctx: MemberContext,
  projectId: string,
  start: string,
  end: string,
) {
  return value(
    await addWorkSession(ctx, {
      projectId,
      startedAt: nov2(start),
      endedAt: nov2(end),
    }),
  ).id;
}

describe("editing a work session", () => {
  test("changes its times and the project's total", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    const id = await worked(ctx, bunny, "09:00", "10:00");

    value(
      await updateWorkSession(ctx, {
        id,
        startedAt: nov2("09:30"),
        endedAt: nov2("11:30"),
      }),
    );

    const time = (await getWorkTime(ctx, bunny))!;
    expect(time.sessions).toEqual([
      {
        id,
        startedAt: new Date(nov2("09:30")),
        endedAt: new Date(nov2("11:30")),
      },
    ]);
    expect(time.totalMs).toBe(120 * 60_000);
  });

  test("is refused when it would overlap another of the member's sessions", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    await worked(ctx, bunny, "09:00", "10:00");
    const id = await worked(ctx, bunny, "10:00", "11:00");

    expect(
      await updateWorkSession(ctx, {
        id,
        startedAt: nov2("09:45"),
        endedAt: nov2("11:00"),
      }),
    ).toEqual({ ok: false, error: "overlaps" });
    expect((await getWorkTime(ctx, bunny))!.totalMs).toBe(120 * 60_000);
  });

  test("is refused when it wouldn't end after it starts", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    const id = await worked(ctx, bunny, "09:00", "10:00");

    expect(
      await updateWorkSession(ctx, {
        id,
        startedAt: nov2("10:00"),
        endedAt: nov2("09:00"),
      }),
    ).toEqual({ ok: false, fieldErrors: { endedAt: "ends-before-start" } });
  });

  test("is refused without an end, once it has ended", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    const id = await worked(ctx, bunny, "09:00", "10:00");

    expect(
      await updateWorkSession(ctx, {
        id,
        startedAt: nov2("09:00"),
        endedAt: "",
      }),
    ).toEqual({ ok: false, fieldErrors: { endedAt: "end-required" } });
  });

  test("moves a running timer's start, and keeps it running", async ({
    ctx,
  }) => {
    const bunny = await project(ctx, "Bunny");
    await worked(ctx, bunny, "09:00", "10:00");
    value(await startTimer(ctx, bunny));
    const [running] = (await getWorkTime(ctx, bunny))!.sessions;

    value(
      await updateWorkSession(ctx, {
        id: running.id,
        startedAt: nov2("10:00"),
        endedAt: "",
      }),
    );

    expect(await runningTimer(ctx)).toEqual({
      sessionId: running.id,
      projectId: bunny,
      projectName: "Bunny",
      startedAt: new Date(nov2("10:00")),
    });
    expect(
      await updateWorkSession(ctx, {
        id: running.id,
        startedAt: nov2("09:59"),
        endedAt: "",
      }),
    ).toEqual({ ok: false, error: "overlaps" });
    expect(
      await updateWorkSession(ctx, {
        id: running.id,
        startedAt: new Date(Date.now() + 3_600_000).toISOString(),
        endedAt: "",
      }),
    ).toEqual({ ok: false, fieldErrors: { startedAt: "in-future" } });
  });

  test("ends a running timer given an end", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));
    const [running] = (await getWorkTime(ctx, bunny))!.sessions;

    value(
      await updateWorkSession(ctx, {
        id: running.id,
        startedAt: nov2("09:00"),
        endedAt: nov2("10:00"),
      }),
    );

    expect(await runningTimer(ctx)).toBeNull();
    expect((await getWorkTime(ctx, bunny))!.totalMs).toBe(60 * 60_000);
  });

  test("of another workspace is refused", async ({ ctx }) => {
    const other = await addMember(await createWorkspace());
    const id = await worked(
      other,
      await project(other, "Theirs"),
      "09:00",
      "10:00",
    );

    expect(
      await updateWorkSession(ctx, {
        id,
        startedAt: nov2("09:00"),
        endedAt: nov2("09:30"),
      }),
    ).toEqual({ ok: false, error: "not-found" });
  });
});

describe("deleting a work session", () => {
  test("takes it off the project's total", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    await worked(ctx, bunny, "09:00", "10:00");
    const id = await worked(ctx, bunny, "11:00", "11:30");

    value(await deleteWorkSession(ctx, id));

    const time = (await getWorkTime(ctx, bunny))!;
    expect(time.sessions).toHaveLength(1);
    expect(time.totalMs).toBe(60 * 60_000);
  });

  test("of the running timer discards it", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));
    const [running] = (await getWorkTime(ctx, bunny))!.sessions;

    value(await deleteWorkSession(ctx, running.id));

    expect(await runningTimer(ctx)).toBeNull();
    expect((await getWorkTime(ctx, bunny))!.sessions).toEqual([]);
  });

  test("of another workspace is refused", async ({ ctx }) => {
    const other = await addMember(await createWorkspace());
    const theirs = await project(other, "Theirs");
    const id = await worked(other, theirs, "09:00", "10:00");

    expect(await deleteWorkSession(ctx, id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect((await getWorkTime(other, theirs))!.sessions).toHaveLength(1);
  });
});

describe("a project's work sessions", () => {
  test("go with it when it is deleted", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    value(await startTimer(ctx, bunny));

    value(await deleteProject({ ...ctx, files: store }, bunny));

    expect(await runningTimer(ctx)).toBeNull();
    expect(await getWorkTime(ctx, bunny)).toBeUndefined();
  });

  test("aren't copied when it is duplicated", async ({ ctx }) => {
    const bunny = await project(ctx, "Bunny");
    await worked(ctx, bunny, "09:00", "10:00");

    const copy = value(await duplicateProject({ ...ctx, files: store }, bunny));

    expect(await getWorkTime(ctx, copy.id)).toEqual({
      sessions: [],
      totalMs: 0,
    });
  });
});

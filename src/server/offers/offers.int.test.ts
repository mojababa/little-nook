import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import { createWorkspace, test as base } from "@tests/integration/fixtures";

import { workspaces } from "@/db/schema";
import type { StorageContext } from "@/server/files/files";
import {
  archivePattern,
  createPattern,
  deletePattern,
} from "@/server/patterns/patterns";
import {
  createProject,
  duplicateProject,
  getProject,
  moveProject,
} from "@/server/projects/projects";

import {
  archiveOffer,
  createOffer,
  deleteOffer,
  getOffer,
  offerChoices,
  restoreOffer,
  updateOffer,
  type OfferInput,
} from "./offers";
import { browseOffers } from "./browse";

const { store } = createTestFileStore();

const test = base.extend<{ ctx: StorageContext }>({
  ctx: async ({}, provide) => {
    await provide({ ...(await createWorkspace()), files: store });
  },
});

const bunny = {
  name: "Sleepy bunny",
  description: "A floppy-eared bunny, 20 cm tall.",
  patternId: "",
  listedPrice: "35.50",
  hourlyRate: "",
  estimatedHours: "",
};

describe("creating an offer", () => {
  test("keeps its details and starts with no finished stock", async ({
    ctx,
  }) => {
    const created = await createOffer(ctx, bunny);
    if (!created.ok) throw new Error(created.error);

    expect(await getOffer(ctx, created.value.id)).toMatchObject({
      name: "Sleepy bunny",
      description: "A floppy-eared bunny, 20 cm tall.",
      pattern: null,
      listedPrice: 3550,
      archived: false,
      finishedStock: 0,
      finishedPieces: [],
      photos: [],
    });
  });

  test("refuses each wrong number, keyed by its input", async ({ ctx }) => {
    expect(
      await createOffer(ctx, {
        ...bunny,
        estimatedHours: "6,5h",
        hourlyRate: "-1",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        estimatedHours: "invalid-hours",
        hourlyRate: "invalid-hourly-rate",
      },
    });
  });
});

/** Starts a project, freeform or from `from`, as its form does. */
async function startProject(
  ctx: StorageContext,
  from: { name?: string; patternId?: string; offerId?: string } = {},
) {
  const created = await createProject(ctx, {
    name: from.name ?? "",
    patternId: from.patternId ?? "",
    offerId: from.offerId ?? "",
    clientName: "",
    dueDate: "",
    agreedPrice: "",
    notes: "",
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

/** Moves the project `id` along to `to`, finishing it with nothing used. */
async function moveTo(
  ctx: StorageContext,
  id: string,
  to: "in_progress" | "done",
  offerId?: string,
) {
  const moved = await moveProject(ctx, {
    id,
    to,
    used: to === "done" ? [] : undefined,
    offerId,
  });
  if (!moved.ok || !moved.value.moved) throw new Error(JSON.stringify(moved));
}

async function finish(ctx: StorageContext, id: string, offerId?: string) {
  await moveTo(ctx, id, "in_progress");
  await moveTo(ctx, id, "done", offerId);
}

async function newOffer(ctx: StorageContext, input: Partial<OfferInput> = {}) {
  const created = await createOffer(ctx, { ...bunny, ...input });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

async function newPattern(ctx: StorageContext, name: string) {
  const created = await createPattern(ctx, {
    name,
    difficulty: "",
    estimatedHours: "",
    overview: "",
    links: [],
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

const stockOf = async (ctx: StorageContext, offerId: string) =>
  (await getOffer(ctx, offerId))?.finishedStock;

describe("finished stock", () => {
  test("counts the offer's pieces that are Done, not those still in the works", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const first = await startProject(ctx, { offerId });
    const second = await startProject(ctx, { offerId });
    await startProject(ctx, { offerId });
    await finish(ctx, first);
    await finish(ctx, second);

    expect(await getOffer(ctx, offerId)).toMatchObject({
      finishedStock: 2,
      finishedPieces: [
        { id: first, name: "Sleepy bunny" },
        { id: second, name: "Sleepy bunny" },
      ],
    });
  });

  test("counts a project linked when it is marked Done", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    const project = await startProject(ctx, { name: "Bunny" });

    await finish(ctx, project, offerId);

    expect(await stockOf(ctx, offerId)).toBe(1);
  });

  test("drops a piece that is reopened", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    const project = await startProject(ctx, { offerId });
    await finish(ctx, project);

    await moveProject(ctx, { id: project, to: "in_progress", confirmed: true });

    expect(await stockOf(ctx, offerId)).toBe(0);
  });

  test("drops a piece unlinked when it is marked Done", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    const project = await startProject(ctx, { offerId });

    await finish(ctx, project, "");

    expect(await stockOf(ctx, offerId)).toBe(0);
    expect((await getProject(ctx, project))?.offer).toBeNull();
  });

  test("counts only the offer's own pieces", async ({ ctx }) => {
    const bunnyId = await newOffer(ctx);
    const bearId = await newOffer(ctx, { name: "Bear" });
    await finish(ctx, await startProject(ctx, { offerId: bearId }));

    expect(await stockOf(ctx, bunnyId)).toBe(0);
    expect(await stockOf(ctx, bearId)).toBe(1);
  });
});

describe("linking a project to an offer", () => {
  test("a project started from an offer is named after it unless named otherwise", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);

    const unnamed = await startProject(ctx, { offerId });
    const named = await startProject(ctx, { offerId, name: "Bunny for Mila" });

    expect(await getProject(ctx, unnamed)).toMatchObject({
      name: "Sleepy bunny",
      offer: { id: offerId, name: "Sleepy bunny", archived: false },
    });
    expect((await getProject(ctx, named))?.name).toBe("Bunny for Mila");
  });

  test("an archived offer, or another workspace's, takes no new projects", async ({
    ctx,
  }) => {
    const archived = await newOffer(ctx);
    await archiveOffer(ctx, archived);
    const theirs = await newOffer({
      ...(await createWorkspace()),
      files: store,
    });
    const input = {
      name: "Bunny",
      patternId: "",
      clientName: "",
      dueDate: "",
      agreedPrice: "",
      notes: "",
    };

    expect(await createProject(ctx, { ...input, offerId: archived })).toEqual({
      ok: false,
      error: "offer-not-found",
    });
    expect(await createProject(ctx, { ...input, offerId: theirs })).toEqual({
      ok: false,
      error: "offer-not-found",
    });
  });

  test("an archived offer takes no new pieces at Done, but keeps those linked", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const linked = await startProject(ctx, { offerId });
    const other = await startProject(ctx, { name: "Bunny" });
    await archiveOffer(ctx, offerId);
    await moveTo(ctx, other, "in_progress");

    const refused = await moveProject(ctx, {
      id: other,
      to: "done",
      used: [],
      offerId,
    });
    await finish(ctx, linked, offerId);

    expect(refused).toEqual({ ok: false, error: "offer-not-found" });
    expect(await stockOf(ctx, offerId)).toBe(1);
  });

  test("finishing asks which offer it is a piece of, starting from its own", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const project = await startProject(ctx, { offerId });
    await moveTo(ctx, project, "in_progress");

    expect(await moveProject(ctx, { id: project, to: "done" })).toMatchObject({
      ok: true,
      value: { moved: false, confirm: { kind: "finish", offerId } },
    });
  });

  test("a duplicated project is a piece of the same offer", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    const project = await startProject(ctx, { offerId });

    const copy = await duplicateProject(ctx, project);
    if (!copy.ok) throw new Error(copy.error);

    expect((await getProject(ctx, copy.value.id))?.offer?.id).toBe(offerId);
  });
});

describe("editing an offer", () => {
  test("changes its details and pattern", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    const pattern = await newPattern(ctx, "Bunny pattern");

    const result = await updateOffer(ctx, {
      id: offerId,
      name: "Sleepy bunny, pink",
      description: "",
      patternId: pattern,
      listedPrice: "",
      hourlyRate: "",
      estimatedHours: "",
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getOffer(ctx, offerId)).toMatchObject({
      name: "Sleepy bunny, pink",
      description: "",
      pattern: { id: pattern, name: "Bunny pattern", archived: false },
      listedPrice: null,
    });
  });

  test("refuses a blank name, a price below 0 or an archived pattern", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const archived = await newPattern(ctx, "Old bunny");
    await archivePattern(ctx, archived);
    const edit = (input: Partial<OfferInput>) =>
      updateOffer(ctx, { id: offerId, ...bunny, ...input });

    expect(await edit({ name: " " })).toEqual({
      ok: false,
      fieldErrors: { name: "name-required" },
    });
    expect(await edit({ listedPrice: "-5" })).toEqual({
      ok: false,
      fieldErrors: { listedPrice: "invalid-price" },
    });
    expect(await edit({ patternId: archived })).toEqual({
      ok: false,
      error: "pattern-not-found",
    });
  });

  test("refuses every wrong input at once, beside a stale pattern", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const archived = await newPattern(ctx, "Old bunny");
    await archivePattern(ctx, archived);

    expect(
      await updateOffer(ctx, {
        id: offerId,
        name: "",
        description: "",
        patternId: archived,
        listedPrice: "a lot",
        hourlyRate: "ten",
        estimatedHours: "six",
      }),
    ).toEqual({
      ok: false,
      error: "pattern-not-found",
      fieldErrors: {
        name: "name-required",
        estimatedHours: "invalid-hours",
        hourlyRate: "invalid-hourly-rate",
        listedPrice: "invalid-price",
      },
    });
    expect(await getOffer(ctx, offerId)).toMatchObject({
      name: "Sleepy bunny",
      listedPrice: 3550,
    });
  });

  test("an offer that no longer exists is refused as a whole", async ({
    ctx,
  }) => {
    expect(
      await updateOffer(ctx, {
        id: crypto.randomUUID(),
        ...bunny,
        hourlyRate: "ten",
      }),
    ).toEqual({ ok: false, error: "not-found" });
  });

  test("keeps a pattern archived since it was chosen", async ({ ctx }) => {
    const pattern = await newPattern(ctx, "Bunny pattern");
    const offerId = await newOffer(ctx, { patternId: pattern });
    await archivePattern(ctx, pattern);

    const result = await updateOffer(ctx, {
      id: offerId,
      ...bunny,
      name: "Renamed",
      patternId: pattern,
    });

    expect(result).toEqual({ ok: true, value: undefined });
  });

  test("another workspace's can't be edited", async ({ ctx }) => {
    const theirs = await newOffer({
      ...(await createWorkspace()),
      files: store,
    });

    expect(await updateOffer(ctx, { id: theirs, ...bunny })).toEqual({
      ok: false,
      error: "not-found",
    });
  });
});

// An offer that history (a project linked to it) refers to can only be
// archived; the rest can be deleted.
describe("archiving and deleting an offer", () => {
  test("one no project is linked to is deleted", async ({ ctx }) => {
    const offerId = await newOffer(ctx);

    expect(await deleteOffer(ctx, offerId)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await getOffer(ctx, offerId)).toBeUndefined();
  });

  test("one a project is linked to can't be deleted, only archived", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    await startProject(ctx, { offerId });

    const deleted = await deleteOffer(ctx, offerId);
    const archived = await archiveOffer(ctx, offerId);

    expect(deleted).toEqual({ ok: false, error: "in-history" });
    expect(archived).toEqual({ ok: true, value: undefined });
    expect(await getOffer(ctx, offerId)).toMatchObject({ archived: true });
  });

  test("an archived one can be restored", async ({ ctx }) => {
    const offerId = await newOffer(ctx);
    await archiveOffer(ctx, offerId);

    expect(await restoreOffer(ctx, offerId)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await getOffer(ctx, offerId)).toMatchObject({ archived: false });
  });

  test("the pattern an offer uses can't be deleted, only archived", async ({
    ctx,
  }) => {
    const pattern = await newPattern(ctx, "Bunny pattern");
    await newOffer(ctx, { patternId: pattern });

    expect(await deletePattern(ctx, pattern)).toEqual({
      ok: false,
      error: "in-history",
    });
  });

  test("another workspace's can't be deleted or archived", async ({ ctx }) => {
    const other = { ...(await createWorkspace()), files: store };
    const theirs = await newOffer(other);

    expect(await deleteOffer(ctx, theirs)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await archiveOffer(ctx, theirs)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await getOffer(other, theirs)).toMatchObject({ archived: false });
  });

  test("deleting the workspace deletes its offers and their projects", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    await finish(ctx, await startProject(ctx, { offerId }));

    await ctx.db.delete(workspaces).where(eq(workspaces.id, ctx.workspaceId));

    expect(await getOffer(ctx, offerId)).toBeUndefined();
  });
});

describe("the catalogue", () => {
  test("lists the offers by name with their finished stock, archived ones only when asked", async ({
    ctx,
  }) => {
    const bear = await newOffer(ctx, { name: "bear", listedPrice: "" });
    await newOffer(ctx, { name: "Owl" });
    const fox = await newOffer(ctx, { name: "Fox" });
    await archiveOffer(ctx, fox);
    await finish(ctx, await startProject(ctx, { offerId: bear }));
    await newOffer({ ...(await createWorkspace()), files: store });

    expect(await browseOffers(ctx)).toEqual([
      {
        id: bear,
        name: "bear",
        listedPrice: null,
        archived: false,
        finishedStock: 1,
        coverId: null,
      },
      expect.objectContaining({
        name: "Owl",
        listedPrice: 3550,
        finishedStock: 0,
      }),
    ]);
    expect(await browseOffers(ctx, { archived: true })).toEqual([
      expect.objectContaining({ name: "Fox", archived: true }),
    ]);
  });

  test("finds offers by part of their name or description", async ({ ctx }) => {
    await newOffer(ctx, { name: "Owl", description: "Big round eyes" });
    await newOffer(ctx, { name: "Bear", description: "" });

    const found = await browseOffers(ctx, { search: "EYES" });

    expect(found.map(({ name }) => name)).toEqual(["Owl"]);
  });

  test("takes % and _ in a search as they are typed", async ({ ctx }) => {
    await newOffer(ctx, { name: "Owl", description: "50% wool" });
    await newOffer(ctx, { name: "Bear", description: "500 g of cotton" });
    await newOffer(ctx, { name: "Fox", description: "fox_tail" });
    await newOffer(ctx, { name: "Cat", description: "foxtail" });

    const names = async (search: string) =>
      (await browseOffers(ctx, { search })).map(({ name }) => name);

    expect(await names("50%")).toEqual(["Owl"]);
    expect(await names("x_t")).toEqual(["Fox"]);
  });
});

describe("the offers a project can be linked to", () => {
  test("are those not archived, by name, and the one it is linked to", async ({
    ctx,
  }) => {
    const pattern = await newPattern(ctx, "Owl pattern");
    const owl = await newOffer(ctx, { name: "Owl", patternId: pattern });
    const bear = await newOffer(ctx, { name: "bear" });
    const fox = await newOffer(ctx, { name: "Fox" });
    const cat = await newOffer(ctx, { name: "Cat" });
    await archiveOffer(ctx, fox);
    await archiveOffer(ctx, cat);

    expect(await offerChoices(ctx)).toEqual([
      { id: bear, name: "bear", patternId: null },
      { id: owl, name: "Owl", patternId: pattern },
    ]);
    expect(await offerChoices(ctx, fox)).toEqual([
      { id: bear, name: "bear", patternId: null },
      { id: fox, name: "Fox", patternId: null },
      { id: owl, name: "Owl", patternId: pattern },
    ]);
  });
});

import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";

import { browsePatterns, type BrowseFilter } from "./browse";
import { addPart, addRow } from "./instructions";
import { archivePattern, createPattern } from "./patterns";

async function addPattern(
  ctx: WorkspaceContext,
  name: string,
  details: { overview?: string; links?: string[] } = {},
) {
  const created = await createPattern(ctx, {
    name,
    difficulty: "",
    estimatedHours: "",
    overview: details.overview ?? "",
    links: (details.links ?? []).map((url) => ({ url, label: "" })),
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

async function browsedNames(ctx: WorkspaceContext, filter?: BrowseFilter) {
  return (await browsePatterns(ctx, filter)).map(({ name }) => name);
}

describe("browsing patterns", () => {
  test("lists the workspace's patterns by name, with what they hold", async ({
    ctx,
  }) => {
    await addPattern(ctx, "sleepy bunny");
    await addPattern(ctx, "Amigurumi whale", {
      links: ["https://youtu.be/dQw4w9WgXcQ"],
    });
    await addPattern(await createWorkspace(), "Someone else's owl");

    expect(await browsePatterns(ctx)).toMatchObject([
      { name: "Amigurumi whale", archived: false, contents: ["link"] },
      { name: "sleepy bunny", archived: false, contents: [] },
    ]);
  });

  test("finds patterns by part of their name or overview, ignoring case", async ({
    ctx,
  }) => {
    await addPattern(ctx, "Sleepy bunny");
    await addPattern(ctx, "Whale", { overview: "Fits in a BUNNY's paws." });
    await addPattern(ctx, "Owl");

    expect(await browsedNames(ctx, { search: " bunny " })).toEqual([
      "Sleepy bunny",
      "Whale",
    ]);
  });

  test("takes a search literally", async ({ ctx }) => {
    await addPattern(ctx, "100% cotton bunny");
    await addPattern(ctx, "1000 stitch blanket");

    expect(await browsedNames(ctx, { search: "100%" })).toEqual([
      "100% cotton bunny",
    ]);
  });

  test("filters by what patterns hold", async ({ ctx }) => {
    await addPattern(ctx, "Sleepy bunny");
    await addPattern(ctx, "Whale", { links: ["https://example.com/whale"] });

    expect(await browsedNames(ctx, { contentType: "link" })).toEqual(["Whale"]);
  });

  test("counts written rows as content once a part has one", async ({
    ctx,
  }) => {
    await addPattern(ctx, "Sleepy bunny");
    const whale = await addPattern(ctx, "Whale", {
      links: ["https://example.com/whale"],
    });
    const owl = await addPattern(ctx, "Owl");
    const body = await addPart(ctx, {
      patternId: whale,
      name: "Body",
      repeatCount: "",
    });
    if (!body.ok) throw new Error(body.error);
    await addRow(ctx, {
      partId: body.value.id,
      instruction: "6 sc in MR",
      stitchCount: "",
      note: "",
    });
    await addPart(ctx, { patternId: owl, name: "Head", repeatCount: "" });

    expect(await browsedNames(ctx, { contentType: "rows" })).toEqual(["Whale"]);
    expect(await browsePatterns(ctx)).toMatchObject([
      { name: "Owl", contents: [] },
      { name: "Sleepy bunny", contents: [] },
      { name: "Whale", contents: ["rows", "link"] },
    ]);
  });

  test("hides archived patterns unless asked for them", async ({ ctx }) => {
    await addPattern(ctx, "Sleepy bunny");
    await archivePattern(ctx, await addPattern(ctx, "Old whale"));

    expect(await browsedNames(ctx)).toEqual(["Sleepy bunny"]);
    expect(await browsedNames(ctx, { archived: true })).toEqual(["Old whale"]);
  });
});

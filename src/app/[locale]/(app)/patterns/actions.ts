"use server";

import { redirect } from "next/navigation";

import {
  archivePattern,
  createPattern,
  deletePattern,
  restorePattern,
  updatePattern,
} from "@/server/patterns/patterns";
import { requireUser, requireWorkspaceContext } from "@/server/session";

import type { PatternError } from "./errors";

// The patterns' server actions: each checks the session, calls the patterns
// module and reports its refusal, if any, as an error code the form shows
// (messages in `Patterns.errors`). Every action is reachable by a direct
// POST, so nothing here trusts the form beyond what the module checks.

export type FormState = { error: PatternError | null };

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/**
 * The pattern form as the patterns module takes it. Links are sent as
 * parallel `linkUrl` and `linkLabel` lists in display order; rows left
 * blank are dropped, as the form starts with one.
 */
async function patternInput(form: FormData) {
  const { locale } = await requireUser();
  const labels = form.getAll("linkLabel").map(String);
  const links = form
    .getAll("linkUrl")
    .map((url, index) => ({ url: String(url), label: labels[index] ?? "" }))
    .filter((link) => link.url.trim() || link.label.trim());
  return {
    name: text(form, "name"),
    difficulty: text(form, "difficulty"),
    estimatedHours: text(form, "estimatedHours"),
    overview: text(form, "overview"),
    links,
    typedIn: locale,
  };
}

export async function createPatternAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await createPattern(ctx, await patternInput(form));
  if (!result.ok) return { error: result.error };
  redirect(`/patterns/${result.value.id}`);
}

export async function updatePatternAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const result = await updatePattern(ctx, {
    id,
    ...(await patternInput(form)),
  });
  if (!result.ok) return { error: result.error };
  redirect(`/patterns/${id}`);
}

/** Archive, restore or delete (`intent`) the pattern `id`. */
export async function patternLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent === "delete") {
    const result = await deletePattern(ctx, id);
    if (!result.ok) return { error: result.error };
    redirect("/patterns");
  }
  const result =
    intent === "restore"
      ? await restorePattern(ctx, id)
      : await archivePattern(ctx, id);
  if (!result.ok) return { error: result.error };
  redirect(`/patterns/${id}`);
}

"use client";

import {
  ArrowDown,
  ArrowUp,
  Pencil,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  addMaterialAction,
  arrangeMaterialsAction,
  updateMaterialAction,
  type FormState,
} from "@/app/[locale]/(app)/patterns/actions";
import { Field } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { editableNumber } from "@/lib/money";
import { itemUnits, quantityDigits } from "@/lib/units";
import type { MaterialChoice, MaterialSlot } from "@/server/patterns/materials";

import { SlotText } from "./materials-list";
import { PatternFormError } from "./pattern-form-error";

const initialState: FormState = { error: null };

type Arrange = (form: FormData) => void;

/**
 * Edits a pattern's material slots on the spot, each saved as it changes.
 * Slots pick their kind of supply, and optionally an item and variant, from
 * `choices`, the inventory in use.
 */
export function MaterialsEditor({
  patternId,
  slots,
  choices,
}: {
  patternId: string;
  slots: MaterialSlot[];
  choices: MaterialChoice[];
}) {
  const t = useTranslations("Patterns.materials");
  // Moves and deletions share one action: one runs at a time.
  const [state, arrange, arranging] = useActionState(
    arrangeMaterialsAction,
    initialState,
  );
  const [editing, setEditing] = useState<string>();
  const addId = useId();

  return (
    <div className="flex flex-col gap-6">
      <PatternFormError code={state.error} />
      {slots.length === 0 ? (
        <p className="text-muted-foreground">{t("noSlots")}</p>
      ) : (
        <ol className="flex flex-col rounded-lg border px-3 sm:px-4">
          {slots.map((slot, index) =>
            editing === slot.id ? (
              <li key={slot.id} className="border-b py-3 last:border-b-0">
                <SlotForm
                  target={{ slot }}
                  choices={choices}
                  onDone={() => setEditing(undefined)}
                  onCancel={() => setEditing(undefined)}
                />
              </li>
            ) : (
              <SlotItem
                key={slot.id}
                slot={slot}
                place={index + 1}
                last={index === slots.length - 1}
                onEdit={() => setEditing(slot.id)}
                arrange={arrange}
                arranging={arranging}
              />
            ),
          )}
        </ol>
      )}
      <section
        aria-labelledby={addId}
        className="flex flex-col gap-3 rounded-lg border border-dashed p-3 sm:p-4"
      >
        <h2 id={addId} className="font-semibold">
          {t("add")}
        </h2>
        {choices.length ? (
          <SlotForm target={{ patternId }} choices={choices} />
        ) : (
          <p className="text-sm text-muted-foreground">
            <Link
              href="/inventory/categories/new"
              className="underline underline-offset-4"
            >
              {t("noCategories")}
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}

function SlotItem({
  slot,
  place,
  last,
  onEdit,
  arrange,
  arranging,
}: {
  slot: MaterialSlot;
  /** Among the pattern's slots, from 1. */
  place: number;
  last: boolean;
  onEdit: () => void;
  arrange: Arrange;
  arranging: boolean;
}) {
  const t = useTranslations("Patterns.materials");
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-b-0">
      <div className="min-w-0 flex-1 basis-60">
        <SlotText slot={slot} />
      </div>
      <div
        role="group"
        aria-label={t("slotActions", { label: slot.label })}
        className="flex"
      >
        <IconButton icon={Pencil} label={t("editSlot")} onClick={onEdit} />
        <ArrangeButton
          arrange={arrange}
          id={slot.id}
          intent="move"
          to={place - 1}
          icon={ArrowUp}
          label={t("moveUp")}
          disabled={arranging || place === 1}
        />
        <ArrangeButton
          arrange={arrange}
          id={slot.id}
          intent="move"
          to={place + 1}
          icon={ArrowDown}
          label={t("moveDown")}
          disabled={arranging || last}
        />
        <ArrangeButton
          arrange={arrange}
          id={slot.id}
          intent="delete"
          icon={Trash2}
          label={t("delete")}
          disabled={arranging}
        />
      </div>
    </li>
  );
}

function IconButton({
  icon: Icon,
  label,
  ...button
}: { icon: LucideIcon; label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      title={label}
      {...button}
    >
      <Icon aria-hidden />
    </Button>
  );
}

/** Moves (to place `to`) or deletes a slot through the editor's action. */
function ArrangeButton({
  arrange,
  id,
  intent,
  to,
  ...button
}: {
  arrange: Arrange;
  id: string;
  intent: "move" | "delete";
  to?: number;
  icon: LucideIcon;
  label: string;
  disabled: boolean;
}) {
  return (
    <form action={arrange} className="contents">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={intent} />
      {to !== undefined && <input type="hidden" name="to" value={to} />}
      <IconButton type="submit" {...button} />
    </form>
  );
}

/**
 * `choices` with what `slot` refers to added where it's missing, i.e.
 * archived, so editing it keeps its category and suggestion on offer.
 */
function withSlotRefs(
  choices: MaterialChoice[],
  slot: MaterialSlot | undefined,
): MaterialChoice[] {
  if (!slot) return choices;
  const { category, suggestedItem: item, suggestedVariant: variant } = slot;
  const withItem = (items: MaterialChoice["items"]) => {
    if (!item) return items;
    const found = items.find((choice) => choice.id === item.id) ?? {
      id: item.id,
      name: item.name,
      unit: slot.unit,
      variants: [],
    };
    const variants =
      variant && !found.variants.some((choice) => choice.id === variant.id)
        ? [...found.variants, { id: variant.id, name: variant.name }]
        : found.variants;
    return upsert(items, { ...found, variants });
  };
  const found = choices.find((choice) => choice.id === category.id) ?? {
    id: category.id,
    name: category.name,
    items: [],
  };
  return upsert(choices, { ...found, items: withItem(found.items) });
}

/** `list` with `entry` in place of the one with its id, or added last. */
function upsert<T extends { id: string }>(list: T[], entry: T): T[] {
  return list.some((other) => other.id === entry.id)
    ? list.map((other) => (other.id === entry.id ? entry : other))
    : [...list, entry];
}

/**
 * Adds a slot to the pattern (`patternId`), or edits one (`slot`). Kept
 * controlled: React resets a form after its action, which would wipe what
 * was typed when the save is refused. The item and variant on offer follow
 * the chosen category and item.
 */
function SlotForm({
  target,
  choices: inUse,
  onDone,
  onCancel,
}: {
  target: { patternId: string } | { slot: MaterialSlot };
  choices: MaterialChoice[];
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("Patterns.materials");
  const tUnits = useTranslations("Inventory.unitNames");
  const locale = useLocale();
  const adding = "patternId" in target;
  const blank = {
    label: "",
    categoryId: "",
    description: "",
    quantity: "",
    unit: "",
    suggestedItemId: "",
    suggestedVariantId: "",
  };
  const [draft, setDraft] = useState(() =>
    adding
      ? blank
      : {
          label: target.slot.label,
          categoryId: target.slot.category.id,
          description: target.slot.description,
          quantity: editableNumber(target.slot.quantity, locale, {
            max: quantityDigits,
          }),
          unit: target.slot.unit,
          suggestedItemId: target.slot.suggestedItem?.id ?? "",
          suggestedVariantId: target.slot.suggestedVariant?.id ?? "",
        },
  );
  const choices = withSlotRefs(inUse, adding ? undefined : target.slot);
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (adding ? addMaterialAction : updateMaterialAction)(
        previous,
        form,
      );
      if (!next.error) {
        if (adding) setDraft(blank);
        onDone?.();
      }
      return next;
    },
    initialState,
  );
  const categoryId = useId();
  const unitId = useId();
  const itemId = useId();
  const variantId = useId();
  const category = choices.find((choice) => choice.id === draft.categoryId);
  const item = category?.items.find(
    (choice) => choice.id === draft.suggestedItemId,
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      {adding ? (
        <input type="hidden" name="patternId" value={target.patternId} />
      ) : (
        <input type="hidden" name="id" value={target.slot.id} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={t("label")}
          name="label"
          placeholder={t("labelPlaceholder")}
          value={draft.label}
          onChange={(event) =>
            setDraft({ ...draft, label: event.target.value })
          }
          required
          autoFocus={!adding}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={categoryId}>{t("category")}</Label>
          <NativeSelect
            id={categoryId}
            name="categoryId"
            required
            value={draft.categoryId}
            onChange={(event) =>
              setDraft({
                ...draft,
                categoryId: event.target.value,
                suggestedItemId: "",
                suggestedVariantId: "",
              })
            }
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">{t("choose")}</NativeSelectOption>
            {choices.map((choice) => (
              <NativeSelectOption key={choice.id} value={choice.id}>
                {choice.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <Field
        label={t("description")}
        name="description"
        placeholder={t("descriptionPlaceholder")}
        value={draft.description}
        onChange={(event) =>
          setDraft({ ...draft, description: event.target.value })
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t("quantity")}
          hint={t("quantityHint")}
          name="quantity"
          inputMode="decimal"
          required
          value={draft.quantity}
          onChange={(event) =>
            setDraft({ ...draft, quantity: event.target.value })
          }
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={unitId}>{t("unit")}</Label>
          <NativeSelect
            id={unitId}
            name="unit"
            required
            value={draft.unit}
            onChange={(event) =>
              setDraft({ ...draft, unit: event.target.value })
            }
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">{t("choose")}</NativeSelectOption>
            {itemUnits.map((unit) => (
              <NativeSelectOption key={unit} value={unit}>
                {tUnits(unit)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      {category && category.items.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor={itemId}>{t("suggestedItem")}</Label>
            <NativeSelect
              id={itemId}
              name="suggestedItemId"
              value={draft.suggestedItemId}
              aria-describedby={`${itemId}-hint`}
              onChange={(event) => {
                const picked = category.items.find(
                  (choice) => choice.id === event.target.value,
                );
                setDraft({
                  ...draft,
                  suggestedItemId: event.target.value,
                  suggestedVariantId: "",
                  // Counted like the item, unless a unit was already chosen.
                  unit: draft.unit || picked?.unit || "",
                });
              }}
              className="w-full [&_select]:h-10"
            >
              <NativeSelectOption value="">
                {t("noSuggestion")}
              </NativeSelectOption>
              {category.items.map((choice) => (
                <NativeSelectOption key={choice.id} value={choice.id}>
                  {choice.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <p id={`${itemId}-hint`} className="text-xs text-muted-foreground">
              {t("suggestionHint")}
            </p>
          </div>
          {item && item.variants.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={variantId}>{t("suggestedVariant")}</Label>
              <NativeSelect
                id={variantId}
                name="suggestedVariantId"
                value={draft.suggestedVariantId}
                onChange={(event) =>
                  setDraft({ ...draft, suggestedVariantId: event.target.value })
                }
                className="w-full [&_select]:h-10"
              >
                <NativeSelectOption value="">
                  {t("noSuggestion")}
                </NativeSelectOption>
                {item.variants.map((choice) => (
                  <NativeSelectOption key={choice.id} value={choice.id}>
                    {choice.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
      )}
      <PatternFormError code={state.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {pending
            ? adding
              ? t("adding")
              : t("saving")
            : adding
              ? t("add")
              : t("save")}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="h-10"
            onClick={onCancel}
          >
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

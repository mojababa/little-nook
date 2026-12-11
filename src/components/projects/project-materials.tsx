"use client";

import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, useId, useState } from "react";

import {
  removeMaterialAction,
  saveMaterialAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import { LabeledInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { plannedQuantity } from "@/lib/materials";
import { editableNumber } from "@/lib/money";
import { quantityDigits } from "@/lib/units";
import type {
  ProjectMaterial,
  Shortfall,
  VariantChoice,
} from "@/server/projects/materials";

import { ProjectFormError } from "./project-form-error";
import { ShortfallWarning } from "./shortfall-warning";
import { supplyName } from "./supply-name";

const initialState: FormState = { error: null };

/**
 * `action` as a form's action state, calling `onSettled` with what it
 * returned once it goes through (not when it's refused, as a whole or
 * input by input).
 */
function useSettledAction(
  action: (previous: FormState, form: FormData) => Promise<FormState>,
  onSettled: (state: FormState) => void,
) {
  return useActionState(async (previous: FormState, form: FormData) => {
    const next = await action(previous, form);
    if (!next.error && !next.fieldErrors) onSettled(next);
    return next;
  }, initialState);
}

/**
 * A project's materials: its pattern's slots, each with the supply chosen
 * for it, and extras. Each can be changed on the spot; while the project
 * reserves its materials (`reserving`), a change warns of what it's short
 * of. `choices` are the supplies in use. Once it is `finished`, they no
 * longer change.
 */
export function ProjectMaterials({
  projectId,
  materials,
  choices,
  reserving,
  finished,
}: {
  projectId: string;
  materials: ProjectMaterial[];
  choices: VariantChoice[];
  reserving: boolean;
  finished: boolean;
}) {
  const t = useTranslations("Projects.materials");
  const [shortfalls, setShortfalls] = useState<Shortfall[]>();
  const headingId = useId();

  return (
    <section
      // Where setting up a project from a pattern continues.
      id="materials"
      aria-labelledby={headingId}
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold tracking-tight">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {finished
            ? t("finishedHint")
            : reserving
              ? t("reservingHint")
              : t("plannedHint")}
        </p>
      </div>
      <ShortfallWarning shortfalls={shortfalls} />
      {materials.length ? (
        <ul className="flex flex-col divide-y rounded-lg border">
          {materials.map((material) => (
            <MaterialItem
              key={material.id}
              material={material}
              choices={choices}
              reserving={reserving}
              finished={finished}
              onSaved={setShortfalls}
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t("none")}</p>
      )}
      {!finished && (
        <div>
          <MaterialDialog
            target={{ projectId }}
            choices={choices}
            onSaved={setShortfalls}
          />
        </div>
      )}
    </section>
  );
}

function MaterialItem({
  material,
  choices,
  reserving,
  finished,
  onSaved,
}: {
  material: ProjectMaterial;
  choices: VariantChoice[];
  reserving: boolean;
  finished: boolean;
  onSaved: (shortfalls: Shortfall[] | undefined) => void;
}) {
  const t = useTranslations("Projects.materials");
  const tUnits = useTranslations("Inventory.units");
  const { slot, variant } = material;
  // Removing only releases: it clears an earlier change's warning.
  const [state, remove, removing] = useSettledAction(removeMaterialAction, () =>
    onSaved(undefined),
  );

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-3 sm:p-4">
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <span className="font-medium">
          {slot ? material.label : t("extra")}
        </span>
        {slot && (
          <span className="text-sm text-muted-foreground">
            {[
              slot.category.name,
              material.description,
              t("patternAmount", {
                quantity: tUnits(slot.unit, { count: slot.quantity }),
              }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {variant && material.quantity !== null ? (
          <>
            <span className="text-sm">
              {supplyName(variant)}
              {variant.archived && ` (${t("archived")})`}
              {" · "}
              {t("planned", {
                quantity: tUnits(variant.unit, { count: material.quantity }),
              })}
            </span>
            <span className="text-sm text-muted-foreground">
              {t("available", {
                quantity: tUnits(variant.unit, { count: variant.available }),
              })}
              {reserving && variant.available < 0 && (
                <span className="font-medium text-destructive">
                  {" · "}
                  {t("short", {
                    quantity: tUnits(variant.unit, {
                      count: -variant.available,
                    }),
                  })}
                </span>
              )}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground italic">
            {t("notChosen")}
          </span>
        )}
        <ProjectFormError code={state.error} />
      </div>
      {!finished && (
        <div className="flex flex-wrap gap-2">
          <MaterialDialog
            target={{ material }}
            choices={choices}
            onSaved={onSaved}
          />
          {!slot && (
            <form action={remove}>
              <input type="hidden" name="id" value={material.id} />
              <Button
                type="submit"
                variant="ghost"
                disabled={removing}
                onClick={(event) => {
                  if (!window.confirm(t("confirmRemove"))) {
                    event.preventDefault();
                  }
                }}
              >
                {t("remove")}
              </Button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

type DialogTarget = { projectId: string } | { material: ProjectMaterial };

/**
 * Chooses the supply a material uses and how much (`material`), or adds an
 * extra one to the project (`projectId`).
 */
function MaterialDialog({
  target,
  choices,
  onSaved,
}: {
  target: DialogTarget;
  choices: VariantChoice[];
  onSaved: (shortfalls: Shortfall[] | undefined) => void;
}) {
  const t = useTranslations("Projects.materials");
  const [open, setOpen] = useState(false);
  // Remounting the form on every opening starts it afresh.
  const [opened, setOpened] = useState(0);
  const material = "material" in target ? target.material : undefined;
  const mapped = material?.variant != null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpened((count) => count + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button variant={material ? "outline" : "default"} />}
      >
        {material ? (mapped ? t("change") : t("choose")) : t("add")}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {material
              ? t("chooseTitle", { label: material.label || t("extra") })
              : t("addTitle")}
          </DialogTitle>
          <DialogDescription>
            {material ? t("chooseIntro") : t("addIntro")}
          </DialogDescription>
        </DialogHeader>
        <MaterialForm
          key={opened}
          target={target}
          choices={choices}
          onDone={(shortfalls) => {
            onSaved(shortfalls);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The supplies `material` can use: those of its slot's kind, with the one
 * it uses kept on offer though it's archived since.
 */
function choicesFor(
  choices: VariantChoice[],
  material: ProjectMaterial | undefined,
): VariantChoice[] {
  const slot = material?.slot;
  const fitting = slot
    ? choices.filter((choice) => choice.categoryId === slot.category.id)
    : choices;
  const current = material?.variant;
  if (!current || fitting.some((choice) => choice.id === current.id)) {
    return fitting;
  }
  return [
    ...fitting,
    {
      id: current.id,
      name: current.name,
      itemId: current.itemId,
      itemName: current.itemName,
      unit: current.unit,
      gramsPerSkein: current.gramsPerSkein,
      metersPerSkein: current.metersPerSkein,
      categoryId: slot?.category.id ?? "",
      available: current.available,
    },
  ];
}

/** `choices` grouped by item, in order. */
function byItem(choices: VariantChoice[]) {
  const groups: {
    itemId: string;
    itemName: string;
    choices: VariantChoice[];
  }[] = [];
  for (const choice of choices) {
    const group = groups.at(-1);
    if (group?.itemId === choice.itemId) group.choices.push(choice);
    else {
      groups.push({
        itemId: choice.itemId,
        itemName: choice.itemName,
        choices: [choice],
      });
    }
  }
  return groups;
}

function MaterialForm({
  target,
  choices: inUse,
  onDone,
}: {
  target: DialogTarget;
  choices: VariantChoice[];
  onDone: (shortfalls: Shortfall[] | undefined) => void;
}) {
  const t = useTranslations("Projects.materials");
  const tInventory = useTranslations("Inventory");
  const tError = useTranslations("Projects.errors");
  const locale = useLocale();
  const material = "material" in target ? target.material : undefined;
  const choices = choicesFor(inUse, material);
  const editable = (quantity: number) =>
    editableNumber(quantity, locale, { max: quantityDigits });
  const [variantId, setVariantId] = useState(material?.variant?.id ?? "");
  const [quantity, setQuantity] = useState(
    material?.quantity != null ? editable(material.quantity) : "",
  );
  const [state, action, pending] = useSettledAction(
    saveMaterialAction,
    (saved) => onDone(saved.shortfalls),
  );
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  const variantSelectId = useId();
  const chosen = choices.find((choice) => choice.id === variantId);

  function choose(id: string) {
    setVariantId(id);
    const next = choices.find((choice) => choice.id === id);
    // What the pattern asks for, as the chosen item is counted.
    const planned =
      next && material?.slot ? plannedQuantity(material.slot, next) : null;
    if (planned !== null) setQuantity(editable(planned));
  }

  return (
    <form
      ref={formRef}
      // Sent from onSubmit, not `action`: a form action resets the form,
      // which would clear what was typed when the save is refused.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => action(form));
      }}
      className="flex flex-col gap-4"
    >
      {material ? (
        <input type="hidden" name="id" value={material.id} />
      ) : (
        <input
          type="hidden"
          name="projectId"
          value={"projectId" in target ? target.projectId : ""}
        />
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={variantSelectId}>{t("supply")}</Label>
        {choices.length ? (
          <NativeSelect
            id={variantSelectId}
            name="variantId"
            value={variantId}
            required={!material?.slot}
            onChange={(event) => choose(event.target.value)}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">
              {material?.slot ? t("noSupply") : t("pickSupply")}
            </NativeSelectOption>
            {byItem(choices).map((group) =>
              group.choices.length === 1 && !group.choices[0].name ? (
                <NativeSelectOption
                  key={group.itemId}
                  value={group.choices[0].id}
                >
                  {group.itemName}
                </NativeSelectOption>
              ) : (
                <NativeSelectOptGroup key={group.itemId} label={group.itemName}>
                  {group.choices.map((choice) => (
                    <NativeSelectOption key={choice.id} value={choice.id}>
                      {supplyName({
                        itemName: choice.itemName,
                        name: choice.name || tInventory("unnamed"),
                      })}
                    </NativeSelectOption>
                  ))}
                </NativeSelectOptGroup>
              ),
            )}
          </NativeSelect>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noSupplies")}</p>
        )}
        {chosen && (
          <p className="text-xs text-muted-foreground">
            {t("availableNow", {
              quantity: tInventory(`units.${chosen.unit}`, {
                count: chosen.available,
              }),
            })}
          </p>
        )}
      </div>
      {(variantId || !material?.slot) && (
        <LabeledInput
          label={
            chosen
              ? t("quantityIn", {
                  unit: tInventory(
                    `unitNames.${chosen.unit}`,
                  ).toLocaleLowerCase(locale),
                })
              : t("quantity")
          }
          hint={t("quantityHint")}
          name="quantity"
          // In the chosen variant's unit, once one is.
          number={{
            marker: chosen
              ? tInventory(`unitMarkers.${chosen.unit}`)
              : undefined,
          }}
          required
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          error={errors.quantity}
        />
      )}
      <ProjectFormError code={state.error} />
      <div className="flex justify-end gap-2">
        <DialogClose render={<Button type="button" variant="outline" />}>
          {t("cancel")}
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  );
}

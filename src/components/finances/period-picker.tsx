"use client";

import Form from "next/form";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { periodChoices, type Period, type PeriodChoice } from "@/lib/periods";

/**
 * The reports' period, as a GET form: the URL holds it, so a report can be
 * bookmarked. A custom range starts from the days shown.
 */
export function PeriodPicker({
  current,
}: {
  current: Period & { choice: PeriodChoice };
}) {
  const t = useTranslations("Finances.reports");
  const [choice, setChoice] = useState(current.choice);

  return (
    <Form
      action="/finances"
      className="flex flex-wrap items-end gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="report-period">{t("period")}</Label>
        <NativeSelect
          id="report-period"
          name="period"
          value={choice}
          onChange={(event) => setChoice(event.target.value as PeriodChoice)}
          className="[&_select]:h-10"
        >
          {periodChoices.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {t(`periods.${option}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {choice === "custom" && (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="report-from">{t("from")}</Label>
            <Input
              id="report-from"
              type="date"
              name="from"
              required
              defaultValue={current.from}
              className="h-10"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="report-to">{t("to")}</Label>
            <Input
              id="report-to"
              type="date"
              name="to"
              required
              defaultValue={current.to}
              className="h-10"
            />
          </div>
        </>
      )}
      <Button type="submit" className="h-10">
        {t("show")}
      </Button>
    </Form>
  );
}

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import type { Currency } from "@/lib/currencies";
import { startOfDay } from "@/lib/dates";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import { hoursAndMinutes } from "@/lib/work-time";
import type { ProjectMargin } from "@/server/finances/reports";

/**
 * The projects sold in a period: what each earned over its materials, and
 * per hour worked on it.
 */
export function ProjectMargins({
  projects,
  currency,
}: {
  projects: ProjectMargin[];
  currency: Currency;
}) {
  const t = useTranslations("Finances.reports");
  const tTimer = useTranslations("Projects.timer");
  const format = useFormatter();
  const money = (amount: number, signed = false) =>
    format.number(fromMinorUnits(amount, currency), {
      ...moneyFormat(currency),
      ...(signed && { signDisplay: "exceptZero" as const }),
    });

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-max text-left text-sm">
        <thead className="text-muted-foreground">
          <tr className="border-b">
            <th className="p-3 font-medium">{t("project")}</th>
            <th className="p-3 text-right font-medium">{t("price")}</th>
            <th className="p-3 text-right font-medium">{t("materialCost")}</th>
            <th className="p-3 text-right font-medium">{t("margin")}</th>
            <th className="p-3 text-right font-medium">{t("timeWorked")}</th>
            <th className="p-3 text-right font-medium">{t("hourlyRate")}</th>
          </tr>
        </thead>
        <tbody className="divide-y tabular-nums">
          {projects.map((project) => (
            <tr key={project.id}>
              <td className="p-3">
                <Link
                  href={`/projects/${project.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {project.name}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {t("soldOn", {
                    date: format.dateTime(startOfDay(project.soldOn), {
                      dateStyle: "medium",
                      timeZone: "UTC",
                    }),
                  })}
                </span>
              </td>
              <td className="p-3 text-right">{money(project.price)}</td>
              <td className="p-3 text-right">{money(project.materialCost)}</td>
              <td className="p-3 text-right font-medium">
                {money(project.margin, true)}
              </td>
              <td className="p-3 text-right">
                {project.workedMs
                  ? tTimer("total", hoursAndMinutes(project.workedMs))
                  : t("noTimeWorked")}
              </td>
              <td className="p-3 text-right">
                {project.hourlyRate === null
                  ? t("noHourlyRate")
                  : t("perHour", {
                      amount: money(project.hourlyRate, true),
                    })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

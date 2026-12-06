import Link from "next/link";
import { useTranslations } from "next-intl";

import type { ItemUnit } from "@/lib/units";
import type { Reservation } from "@/server/projects/materials";

/** The projects reserving a variant, each with how much. */
export function VariantReservations({
  reservations,
  unit,
}: {
  reservations: Reservation[];
  unit: ItemUnit;
}) {
  const t = useTranslations();
  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-semibold tracking-tight">
        {t("Inventory.reservations.title")}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t("Inventory.reservations.hint")}
      </p>
      {reservations.length ? (
        <ul className="flex flex-col divide-y rounded-lg border">
          {reservations.map((reservation) => (
            <li
              key={reservation.projectId}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-3 text-sm"
            >
              <Link
                href={`/projects/${reservation.projectId}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {reservation.projectName}
              </Link>
              <span className="text-muted-foreground">
                {t("Inventory.reservations.entry", {
                  status: t(`Projects.statuses.${reservation.status}`),
                  quantity: t(`Inventory.units.${unit}`, {
                    count: reservation.quantity,
                  }),
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("Inventory.reservations.none")}
        </p>
      )}
    </section>
  );
}

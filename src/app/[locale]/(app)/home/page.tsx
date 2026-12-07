import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { ContinueButton } from "@/components/home/continue-button";
import { HomeTimer } from "@/components/home/home-timer";
import { LowStockBadge } from "@/components/inventory/low-stock-badge";
import { currencyName } from "@/lib/currencies";
import { startOfDay, today } from "@/lib/dates";
import { dueSoonDays } from "@/lib/projects";
import { getWorkspace } from "@/server/accounts/workspaces";
import {
  getHome,
  type DueProject,
  type Home,
  type HomeProject,
} from "@/server/home/home";
import { requireUser, requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.home");
  return { title: t("title") };
}

export default async function HomePage() {
  const t = await getTranslations("AppPages");
  return (
    <main className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("home.title")}
        </h1>
        <Suspense>
          <Welcome />
        </Suspense>
      </div>
      <Suspense>
        <Dashboard />
      </Suspense>
    </main>
  );
}

async function Welcome() {
  const [t, format, locale] = await Promise.all([
    getTranslations("AppPages.home"),
    getFormatter(),
    getLocale(),
  ]);
  const [user, ctx] = await Promise.all([
    requireUser(),
    requireWorkspaceContext(),
  ]);
  const workspace = await getWorkspace(ctx);
  return (
    <>
      <p className="text-lg">{t("greeting", { name: user.name })}</p>
      <p className="text-muted-foreground">
        {t("workspace", {
          workspace: workspace.name,
          currency: currencyName(workspace.currency, locale),
          example: format.number(1234.5, {
            style: "currency",
            currency: workspace.currency,
          }),
        })}
      </p>
    </>
  );
}

/**
 * What matters on opening the app: Continue, the running timer, a new
 * user's first steps, then the projects in progress, client orders due
 * soon and supplies running low.
 */
async function Dashboard() {
  const home = await getHome(await requireWorkspaceContext());
  const settingUp = !home.setUp.inventory || !home.setUp.patterns;
  return (
    <>
      <ContinueButton bookmarks={home.bookmarks} />
      {home.timer && <HomeTimer timer={home.timer} />}
      {settingUp && <GetStarted setUp={home.setUp} />}
      <InProgress projects={home.inProgress} />
      <DueSoon projects={home.dueSoon} />
      <LowStock lowStock={home.lowStock} hasInventory={home.setUp.inventory} />
    </>
  );
}

/** A section of Home, with its heading, labelled by it as `id`. */
function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const headingId = `home-${id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Text for a section with nothing in it. */
function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}

const listStyle = "flex flex-col divide-y rounded-lg border";

/** A new user's first steps: adding inventory and writing up a pattern. */
function GetStarted({ setUp }: { setUp: Home["setUp"] }) {
  const t = useTranslations("Home");
  const steps = [
    {
      done: setUp.inventory,
      href: "/inventory/items/new",
      title: t("addInventory"),
      hint: t("addInventoryHint"),
    },
    {
      done: setUp.patterns,
      href: "/patterns/new",
      title: t("createPattern"),
      hint: t("createPatternHint"),
    },
  ];
  return (
    <Section id="get-started" title={t("getStarted")}>
      <p className="text-muted-foreground">{t("getStartedIntro")}</p>
      <ol className={listStyle}>
        {steps.map((step) => (
          <li key={step.href} className="flex flex-col gap-0.5 px-4 py-3">
            {step.done ? (
              <span className="flex items-center gap-2 font-medium text-muted-foreground">
                <Check aria-hidden className="size-4 text-green-600" />
                <s>{step.title}</s>
                <span className="sr-only">({t("stepDone")})</span>
              </span>
            ) : (
              <>
                <Link
                  href={step.href}
                  className="font-medium underline underline-offset-4"
                >
                  {step.title}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {step.hint}
                </span>
              </>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function InProgress({ projects }: { projects: HomeProject[] }) {
  const t = useTranslations();
  return (
    <Section id="in-progress" title={t("Home.inProgress")}>
      {projects.length === 0 ? (
        <Empty>
          {t("Home.noneInProgress")}{" "}
          <Link href="/projects/new" className="underline underline-offset-4">
            {t("Home.startProject")}
          </Link>
        </Empty>
      ) : (
        <ul className={listStyle}>
          {projects.map(({ id, name, progress }) => (
            <li key={id} className="flex flex-col gap-1.5 px-4 py-3">
              <Link
                href={`/projects/${id}`}
                className="font-medium break-words underline-offset-4 hover:underline"
              >
                {name}
              </Link>
              {progress.rows > 0 && (
                <>
                  <span className="text-sm text-muted-foreground">
                    {t("Projects.progress.summary", progress)}
                  </span>
                  <div
                    aria-hidden
                    className="h-1.5 overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full rounded-full bg-green-600 dark:bg-green-500"
                      style={{
                        width: `${(progress.rowsDone / progress.rows) * 100}%`,
                      }}
                    />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function DueSoon({ projects }: { projects: DueProject[] }) {
  const t = useTranslations("Home");
  const format = useFormatter();
  const day = today();
  return (
    <Section id="due-soon" title={t("dueSoon")}>
      {projects.length === 0 ? (
        <Empty>{t("noneDueSoon", { days: dueSoonDays })}</Empty>
      ) : (
        <ul className={listStyle}>
          {projects.map((project) => {
            const date = format.dateTime(startOfDay(project.dueDate), {
              dateStyle: "medium",
              timeZone: "UTC",
            });
            const overdue = project.dueDate < day;
            return (
              <li key={project.id} className="flex flex-col gap-0.5 px-4 py-3">
                <Link
                  href={`/projects/${project.id}`}
                  className="font-medium break-words underline-offset-4 hover:underline"
                >
                  {project.name}
                </Link>
                <span className="text-sm">
                  <span className={overdue ? "text-destructive" : undefined}>
                    {overdue ? t("overdue", { date }) : t("due", { date })}
                  </span>
                  {project.clientName && (
                    <span className="text-muted-foreground">
                      {" · "}
                      {t("forClient", { client: project.clientName })}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function LowStock({
  lowStock,
  hasInventory,
}: {
  lowStock: Home["lowStock"];
  hasInventory: boolean;
}) {
  const t = useTranslations();
  return (
    <Section id="low-stock" title={t("Home.lowStock")}>
      {lowStock.length > 0 ? (
        <ul className={listStyle}>
          {lowStock.map((variant) => {
            const quantity = (count: number) =>
              t(`Inventory.units.${variant.unit}`, { count });
            return (
              <li
                key={variant.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <Link
                    href={`/inventory/variants/${variant.id}`}
                    className="font-medium break-words underline-offset-4 hover:underline"
                  >
                    {variant.name
                      ? `${variant.itemName} · ${variant.name}`
                      : variant.itemName}
                  </Link>
                  <span className="text-sm">
                    {variant.threshold === null
                      ? t("Inventory.available", {
                          quantity: quantity(variant.available),
                        })
                      : t("Notifications.left", {
                          quantity: quantity(variant.available),
                          threshold: quantity(variant.threshold),
                        })}
                  </span>
                </div>
                <LowStockBadge />
              </li>
            );
          })}
        </ul>
      ) : hasInventory ? (
        <Empty>{t("Home.noneLow")}</Empty>
      ) : (
        <Empty>
          {t("Home.noInventory")}{" "}
          <Link
            href="/inventory/items/new"
            className="underline underline-offset-4"
          >
            {t("Home.addInventory")}
          </Link>
        </Empty>
      )}
    </Section>
  );
}

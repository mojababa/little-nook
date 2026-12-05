"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { cn } from "cn";
import { GripVertical } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import {
  startTransition,
  useActionState,
  useId,
  useOptimistic,
  useState,
} from "react";

import {
  moveProjectAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import { canMove, projectStatuses, type ProjectStatus } from "@/lib/projects";
import type { ProjectCard } from "@/server/projects/projects";

import { ProjectFormError } from "./project-form-error";

const initialState: FormState = { error: null };

type Board = Record<ProjectStatus, ProjectCard[]>;
type Move = { id: string; to: ProjectStatus };

/** `board` with the card `id` moved to the top of column `to`. */
function moved(board: Board, { id, to }: Move): Board {
  const card = Object.values(board)
    .flat()
    .find((candidate) => candidate.id === id);
  if (!card) return board;
  const next = Object.fromEntries(
    projectStatuses.map((status) => [
      status,
      board[status].filter((candidate) => candidate.id !== id),
    ]),
  ) as Board;
  next[to] = [{ ...card, status: to }, ...next[to]];
  return next;
}

/**
 * The project board: a fixed column per status, with each project's card
 * dragged to another column to move it (by mouse, by touch after a short
 * press, or by keyboard). Columns the project state machine doesn't allow
 * from the card's dim while it is dragged, and refuse it.
 */
export function ProjectBoard({ board }: { board: Board }) {
  const t = useTranslations("Projects");
  const [state, action] = useActionState(moveProjectAction, initialState);
  const [shown, moveShown] = useOptimistic(board, moved);
  const [dragged, setDragged] = useState<ProjectCard>();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press first, so a swipe still scrolls the page.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  );

  function start(event: DragStartEvent) {
    setDragged(event.active.data.current?.card as ProjectCard | undefined);
  }

  function end(event: DragEndEvent) {
    setDragged(undefined);
    const card = event.active.data.current?.card as ProjectCard | undefined;
    const to = event.over?.id as ProjectStatus | undefined;
    if (!card || !to || to === card.status || !canMove(card.status, to)) {
      return;
    }
    const form = new FormData();
    form.set("id", card.id);
    form.set("to", to);
    startTransition(() => {
      moveShown({ id: card.id, to });
      action(form);
    });
  }

  return (
    <DndContext
      id={useId()}
      sensors={sensors}
      onDragStart={start}
      onDragEnd={end}
      onDragCancel={() => setDragged(undefined)}
    >
      <ProjectFormError code={state.error} />
      <div
        aria-label={t("boardLabel")}
        role="region"
        className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0"
      >
        {projectStatuses.map((status) => (
          <Column
            key={status}
            status={status}
            cards={shown[status]}
            refuses={dragged ? !canMove(dragged.status, status) : false}
            draggedFrom={dragged?.status}
          />
        ))}
      </div>
      <DragOverlay>{dragged && <CardBody card={dragged} lifted />}</DragOverlay>
    </DndContext>
  );
}

/** Moves into and out of these record transactions, which aren't there yet. */
const closedColumns: readonly ProjectStatus[] = ["done", "sold"];

function Column({
  status,
  cards,
  refuses,
  draggedFrom,
}: {
  status: ProjectStatus;
  cards: ProjectCard[];
  /** Whether the card being dragged can't move here. */
  refuses: boolean;
  draggedFrom?: ProjectStatus;
}) {
  const t = useTranslations("Projects");
  const { setNodeRef, isOver } = useDroppable({
    id: status,
    disabled: refuses,
  });

  return (
    <section
      ref={setNodeRef}
      aria-label={t(`statuses.${status}`)}
      className={cn(
        "flex w-64 shrink-0 snap-start flex-col gap-2 rounded-lg border bg-muted/40 p-2 transition-opacity",
        refuses && draggedFrom !== status && "opacity-40",
        isOver && !refuses && "border-primary bg-primary/5",
      )}
    >
      <h2
        aria-hidden
        className="flex items-baseline justify-between gap-2 px-1 text-sm font-semibold"
      >
        {t(`statuses.${status}`)}
        <span className="font-normal text-muted-foreground tabular-nums">
          {cards.length}
        </span>
      </h2>
      {cards.length ? (
        <ul className="flex flex-col gap-2">
          {cards.map((card) => (
            <DraggableCard key={card.id} card={card} />
          ))}
        </ul>
      ) : (
        <p className="px-1 py-2 text-sm text-muted-foreground">
          {closedColumns.includes(status)
            ? t("comingSoonColumn")
            : t("emptyColumn")}
        </p>
      )}
    </section>
  );
}

/**
 * A card that mouse and touch drag as a whole, and the keyboard through
 * its grip: keys pressed on the card's link must still follow it.
 */
function DraggableCard({ card }: { card: ProjectCard }) {
  const t = useTranslations("Projects");
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } =
    useDraggable({
      id: card.id,
      data: { card },
      // Done and Sold projects can't move anywhere yet.
      disabled: closedColumns.includes(card.status),
    });
  const { onKeyDown, ...pointer } = listeners ?? {};

  return (
    <li
      ref={setNodeRef}
      {...pointer}
      className={cn("relative", isDragging && "opacity-30")}
    >
      <CardBody card={card} />
      {!closedColumns.includes(card.status) && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          onKeyDown={onKeyDown as React.KeyboardEventHandler | undefined}
          aria-label={t("moveCard", { name: card.name })}
          className="absolute top-2 right-1 flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
      )}
    </li>
  );
}

/** What a card shows: the project's name, linking to it, client and due date. */
function CardBody({ card, lifted }: { card: ProjectCard; lifted?: boolean }) {
  const t = useTranslations("Projects");
  const format = useFormatter();
  return (
    <div
      className={cn(
        "flex cursor-grab touch-manipulation flex-col gap-1 rounded-md border bg-background py-3 pr-9 pl-3 text-sm select-none [-webkit-touch-callout:none]",
        lifted && "cursor-grabbing shadow-lg",
      )}
    >
      <Link
        href={`/projects/${card.id}`}
        className="font-medium break-words underline-offset-4 hover:underline"
        draggable={false}
      >
        {card.name}
      </Link>
      {card.clientName && (
        <span className="text-muted-foreground">
          {t("cardFor", { client: card.clientName })}
        </span>
      )}
      {card.dueDate && (
        <span className="text-muted-foreground">
          {t("cardDue", {
            date: format.dateTime(new Date(`${card.dueDate}T00:00:00Z`), {
              dateStyle: "medium",
              timeZone: "UTC",
            }),
          })}
        </span>
      )}
    </div>
  );
}

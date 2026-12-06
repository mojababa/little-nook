# Reservations are derived from project materials and project status

A reservation is not a row of its own. A project material (`project_materials`) records the variant a project uses and the quantity planned; it reserves that quantity exactly while its project is In progress or Paused (`reservingStatuses` in `src/lib/projects.ts`). Reserved is the sum of those quantities per variant, and Available is On hand less Reserved, both computed when stock is read (`stockOf` in `src/server/ledger/stock.ts`), as On hand already is from the ledger.

We considered creating reservation rows on the move to In progress and deleting them on the move back or on deletion. That needs every move, every edit to a material of an active project, project deletion and (later) Done to keep the rows in step with the materials, and a missed path leaves stock reserved by nothing visible. Deriving them makes the status rules hold by construction: moving a project, changing its materials or deleting it (the materials cascade with it) is all it takes.

**Consequences**

- Services still act on the change: moving a project in or out of the reserving statuses, changing a material, or deleting a project refreshes the low-stock alerts of the variants involved, and reports shortfalls (`projectShortfalls`) as a warning in its result. Over-reserving is never refused, so Available may be below 0.
- Marking a project Done releases its reservations simply by leaving the reserving statuses; its Consumption transactions (`src/server/projects/consumption.ts`) then lower On hand instead. Moving it back deletes them and re-reserves the same way. A finished project's materials can't change, so reopening it reserves exactly what it did before.
- Project materials are history to the inventory (docs/adr/0001): they refer to their slot's category and their variant with `no action` foreign keys and belong to the workspace directly.
- There is no reservation history: once released, a reservation leaves no trace beyond the project material itself.

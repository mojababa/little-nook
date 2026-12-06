# Archive vs. delete is enforced by foreign keys

Categories, items and variants (and later patterns and offers) that any history refers to — a transaction, reservation, pattern material slot or project material — can only be archived; the rest can be hard-deleted.

We enforce this with the database rather than with a list of checks in the service layer. Every table that holds history refers to the records it uses with a foreign key that has the default `on delete no action`. A hard delete (including the cascade from a category to its items and variants) then fails with a foreign key violation whenever history still refers to anything it would remove, and the module deleting it (inventory, patterns) reports that as `in-history` (`src/server/history.ts`). The UI then offers to archive instead.

**Consequences**

- A new kind of history is covered by declaring its foreign keys this way: there is no list of referencing tables to keep in step.
- History tables must use `no action`, not `restrict` or `cascade`: `no action` is checked at the end of the statement, so deleting a whole workspace (which cascades to both the history and the inventory) still works, as long as the history table also belongs to the workspace with `on delete cascade`. It has to belong directly: a table reached only through another cascade (e.g. pattern material slots through their pattern) is emptied after the inventory's check has run, so the workspace delete fails. Pattern material slots carry their own `workspace_id` for this.
- The service can't tell in advance whether a delete will be allowed; it tries it in a transaction. The UI offers both Delete and Archive and explains a refused delete.
- Ledger transactions (`ledger_transactions`) are the first real history table, and refer to variants only; pattern material slots (`pattern_material_slots`) refer to a category and optionally an item and variant; projects (`projects`) refer to the pattern they were started from; project materials (`project_materials`, which also hold reservations: docs/adr/0002) refer to a category and a variant. Until offers exist, integration tests also use a stand-in table (`test_history`, created in `tests/integration/global-setup.ts`) built the same way, which can refer to a category, item or pattern directly.

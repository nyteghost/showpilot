# Work Orders import (stages, power, install notes) — design

Date: 2026-12-01 · Branch: `claude` · Status: awaiting approval

## Intent

Mark's crew installs power, builds stages and staffs the engineering service desk. Today ShowPilot knows *where* exhibitor power goes (Floor Map colours booths) but not *where inside the booth*, not the big room/show power, and nothing about stage orders. All of that already lives in one Momentus list: **Work Order Items → view "ShowPilot"**. This feature imports that one export and puts each line where the crew needs it.

Mark's requirement: **as accurate as possible.** When ShowPilot is not sure, it says "verify" instead of guessing.

## What the Momentus data looks like (observed 2026-12-01)

View "ShowPilot" (Work Order Items), criteria: Start Date last 5 / next 60 days, Department Utility (POWER) + Engineering (EE). Columns: Bill-To Account - Order, Exhibitor - Order, Exhibitor Booth Number, Order Units, Description, Start Date, Order, Item Status, Event ID, Event, End Date, Department - Work Orders, Department - Order, Department, End Date - Event, Event Manager - Event, Additional Spaces, Space, Space - Order, Item Notes, Notes, Note, Ordered Item Line Number, Venue - Event.

- **Item Notes** holds the real instructions ("Stage Size: 24x12x32", "Service Desk Hours: 2pm - 5pm", banner instructions) **and** Momentus' automatic change log, e.g. `- Effective 11/19/26 09:07 AM 10 amp - 120v: (…)(2100 2100-000): Units changed from 1.00 to 5.00 by user SCOLLINS`. Entries are separated by `- `.
- **Note / Notes** were empty on every line checked.
- **Venue - Event** is `CGC (10)` for us; CEPAC rows (e.g. "PAC Ballroom AB") appear in the same view.
- Stage lines: `Stage Deck Piece: 4' x 8'` (units = decks), `Stage Deck Piece: 4' x 8' Stage Size 24x12x32`, `Stage Deck Piece: 12x16x3ft`, `Stage: 4' x 8' Section`, `Stage Stairs: Five Step Unit`, `Stage Hand Rail`, `Stage Skirting (8' long / adjustable height)`, `… (Discounted per Addendum)`.
- Power: exhibitor `10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)`, `20amp - 120v: Non-Exhibit (…)`, `20 amp - 120v: BR/MR FIRST FREE`, `100amp - 208v Three Phase`, `200amp - 480v Three Phase - Stage`. 100A+ is never an exhibitor order (Mark).
- Other EE lines: `Engineering Service Desk`, `Banner Installation`, `Labor - Banner Hang`.

## Goals

1. One Excel export of the Work Order Items "ShowPilot" view feeds Stage Planner, Floor Map and a per-show install list.
2. Exhibitor placement notes ("back left corner") appear next to that booth on the Floor Map and in its list.
3. Stage orders appear in the show's Stage Planner with counts, dates and size **only when Momentus states one**; otherwise "Size: verify".
4. Stage Planner warns when planned decks ≠ ordered decks.
5. Room/show power (non-exhibit, BR/MR, 100A+), service desk hours and banners appear as a per-show install list with their notes.
6. Re-importing a newer export shows what changed (added, removed, units changed) for that Event ID.

## Non-goals

- No live Momentus connection (needs IT API access).
- No changes to Momentus data; the existing view is used as is.
- No Today-panel / staffing integration yet (later).
- No automatic placement of power *within* a booth on the drawing — the note is shown as text.

## Anti-goals (failure even if it "works")

- A CEPAC line appearing anywhere in CGC output.
- The automatic change log shown as if it were an instruction.
- A stage size, booth, or event inferred from loose text and presented as fact.
- An import overwriting a stage size or layout Mark entered by hand.
- A line attached to a show by name instead of exact Event ID.

## Constraints

- Offline Windows portable app; Linux kept working. No new runtime deps (ExcelJS already used).
- CGC only (`AGENTS.md`). Event ID is the only automatic link to a saved show.
- Public repo: tests use synthetic data only; no real exhibitor names or orders committed.

## Approaches considered

1. **One Work Orders import (chosen).** One export → parser → three destinations. Reuses Mark's existing view; one step per show; everything keyed by Event ID.
2. Extend the existing Floor Map PDF reader for notes + a separate stage import. Smaller changes but two exports, two load points, and big power still has no home.
3. Live pull from Momentus API. No exports, but needs IT approval/credentials; not available.

Mark handed over the how ("do what you think is best… as accurate as possible"); option 1 is Claude's call.

## Design

### 1. Reading the export — `src/lib/showpilot-work-orders.ts` (pure, testable)

`readWorkOrderSheet(file): Promise<WorkOrderImport | null>` — ExcelJS, first sheet, header row found by required names (`Event ID`, `Description`, `Order Units`, `Venue - Event`) anywhere in the first 10 rows / 60 columns, any column order. Returns `null` if not this report.

```ts
type WorkOrderLine = {
  eventId: string; event: string; venue: "CGC" | "CEPAC" | "unknown";
  space: string; exhibitor: string; booth: string;
  description: string; units: number; startDate: string; endDate: string; // ISO
  order: string; lineNo: string; status: string;
  notes: string[];        // human instructions only
  changes: string[];      // Momentus change-log entries (kept for "what changed", never shown as instructions)
  kind: WorkOrderKind;
};
type WorkOrderKind = "stage-deck" | "stage-stairs" | "stage-rail" | "stage-skirt" | "stage-power"
  | "exhibitor-power" | "room-power" | "service-desk" | "banner" | "other";
type WorkOrderImport = { lines: WorkOrderLine[]; skipped: { cepac: number; cancelled: number; noEventId: number } };
```

- **Notes:** split `Item Notes` + `Notes` + `Note` on leading `- `; an entry matching `^Effective \d{2}/\d{2}/\d{2} \d{1,2}:\d{2} [AP]M .* by user \S+` (or containing `changed from … to … by user`) goes to `changes`; everything else to `notes`. A change entry that also contains trailing human text after the log sentence (seen: `… by user SCOLLINS - Stage Size: 24x12x32`) is split on ` - ` so the human part is kept.
- **Excluded:** `Venue - Event` not CGC → counted in `skipped.cepac`; `Item Status` cancelled → `skipped.cancelled`; no Event ID → `skipped.noEventId`. Counts are shown to the user.
- **Kind:** from description: stage deck/section → `stage-deck`; stairs; hand rail; skirting; `amp … stage` → `stage-power`; ≥100 amp or `non-exhibit` or `BR/MR` → `room-power`; other amp lines with exhibitor or booth → `exhibitor-power`, without → `room-power`; `service desk`; `banner`; else `other`.

### 2. Stage size parsing — `stageSizeFrom(line)`

Looks in description then notes for `Stage Size[: ]W x L x H` or `WxLxH(ft|")` patterns. Returns `{width, length, heightIn, source: "description"|"note", text}` only for an unambiguous match; feet for W/L, height in inches if no unit and ≤ 60, feet→inches if `ft`. Anything else → no size (UI says "Size: verify — check email or diagram").

### 3. Linking to shows

Lines grouped by Event ID; attached only to a saved Events record with the same Event ID (same rule as Exhibitor Orders). Unmatched IDs are listed ("not in Events yet") and not attached. Saved per Event ID in the existing local store used for event attachments; a newer import for the same Event ID replaces the older one after showing the difference (added / removed / units changed, keyed by Order + line number).

### 4. Destinations

- **Stage Planner (per Event ID):** read-only "Momentus stage order" box: decks, stairs, rails, skirting, dates, size (with source) or "Size: verify", and notes. Button "Start stage from this order" only when a size was parsed and no saved stage exists; never overwrites. Warning when planned decks × quantity ≠ ordered decks.
- **Floor Map:** exhibitor-power lines become `OrderLine`s for the selected Event ID (same booth placement and colours as today). Booths whose lines have notes get a small note badge on the map and their notes in the side list and in the downloaded PDF/CSV legend. Notes are text only.
- **Install list (show record in Events):** grouped by date then room: room power, stage power, service desk (with hours from notes), banners, other EE, each with units and notes. Printable.

### 5. UI entry point

In Events → show record → Exhibitor Orders area, add "Import Momentus work orders (Excel)". The import screen shows: lines found per Event ID, skipped counts (CEPAC / cancelled / no ID), and for re-imports the change list; user confirms before saving.

## Testing

Synthetic fixtures only. Parser: header in any order; CEPAC/cancelled/no-ID skipped; change-log stripped incl. the mixed `… by user X - Stage Size: 24x12x32` case; kinds; units. Size parser: the four observed forms + ambiguous text → none. Linking: exact ID only. Re-import diff. Stage deck-count warning. Floor Map entries keep existing colouring and carry notes.

## Left to the builder

Exact component layout and wording; storage helper reuse; whether the install list also offers CSV.

## Calls Claude made (for Mark to check)

- Excel export only for this import (the Floor Map's existing PDF path stays as is).
- Cancelled items are skipped.
- Newer import replaces older for the same Event ID, after showing the changes.
- 100A+ and "non-exhibit"/"BR/MR" power always go to the install list, never the booth map.

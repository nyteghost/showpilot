# Momentus Work Orders Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import the Momentus Work Order Items "ShowPilot" Excel export once per show and feed Stage Planner, Floor Map and a per-show install list, keyed by Event ID.

**Architecture:** A pure parser turns a string grid into `WorkOrderLine`s (ExcelJS only converts the sheet to that grid). Pure helpers derive stage summaries, install lists and floor-map lines. Lines are stored per Event ID in localStorage; three UI spots read them.

**Tech Stack:** React 19 + TypeScript, ExcelJS (already a dependency), Vitest (CI) / `bun test` (local, pure files only).

**Spec:** `docs/superpowers/specs/2026-12-01-work-orders-import-design.md`

## Global Constraints

- CGC only: a line whose `Venue - Event` is not CGC, or whose Space starts with `PAC `, is never stored or shown.
- Event ID is the only automatic link to a saved show; never match by name.
- Momentus change-log entries are never shown as instructions.
- An import never overwrites a stage size/layout already saved for that Event ID.
- No new dependencies. Tests use synthetic names/IDs only (public repo).
- Work on branch `claude`; push only after `bun test` (pure files) passes; CI run must be green before reporting done.

## Review Focus

1. Export arrives with a title row, date group rows, or a different column order → still parsed; group rows are ignored, not counted as "no Event ID". (Task 1 test `ignores title and group rows`.)
2. The same order line appears twice in one export → counted once. (Task 1 test `dedupes by order and line number`.)
3. Item Notes containing only change-log entries → `notes` is empty and no note badge appears. (Task 1 test `change log only gives no notes`; Task 6 test `entries without notes have no badge`.)
4. Export contains an Event ID that is not in Events yet → listed as "not in Events", nothing saved for it. (Task 4 test `unmatched ids are reported, not saved`.)
5. Units given as `"1.00"`, `"45.00"`, blank or `0` → numbers parsed; blank/0 lines skipped. (Task 1 test `parses units and skips zero`.)

---

### Task 1: Parse the Work Order Items grid

**Files:**
- Create: `src/lib/showpilot-work-orders.ts`
- Test: `src/test/showpilot-work-orders.test.ts`

**Interfaces:**
- Produces:
  - `type WorkOrderKind = "stage-deck"|"stage-stairs"|"stage-rail"|"stage-skirt"|"stage-power"|"exhibitor-power"|"room-power"|"service-desk"|"banner"|"other"`
  - `type WorkOrderLine = {eventId:string;event:string;space:string;exhibitor:string;booth:string;description:string;units:number;startDate:string;endDate:string;order:string;lineNo:string;status:string;notes:string[];changes:string[];kind:WorkOrderKind}` (dates ISO `YYYY-MM-DD` or `""`)
  - `type WorkOrderImport = {lines:WorkOrderLine[];skipped:{cepac:number;cancelled:number;noEventId:number}}`
  - `splitItemNotes(text:string):{notes:string[];changes:string[]}`
  - `workOrderKind(description:string, exhibitor:string, booth:string):WorkOrderKind`
  - `parseWorkOrderGrid(grid:string[][]):WorkOrderImport|null`
  - `readWorkOrderSheet(file:File):Promise<WorkOrderImport|null>` (ExcelJS → grid; Date cells → `YYYY-MM-DD`, rich text → plain)

- [ ] **Step 1: Write failing tests** (pure functions; no ExcelJS import in this file)

```ts
it("splits notes from Momentus change log",()=>{
 expect(splitItemNotes("- Service Desk Hours: 2pm - 5pm.")).toEqual({notes:["Service Desk Hours: 2pm - 5pm."],changes:[]});
 const mixed=splitItemNotes("- Effective 10/23/26 01:07 PM Stage Deck Piece: 4' x 8'(2150 2150-065): Units changed from 4.00 to 9.00 by user ABC - Stage Size: 24x12x32");
 expect(mixed.notes).toEqual(["Stage Size: 24x12x32"]);
 expect(mixed.changes[0]).toMatch(/Units changed from 4\.00 to 9\.00/);
});
it("change log only gives no notes",()=>expect(splitItemNotes("- Effective 11/19/26 09:07 AM 10 amp - 120v: (x)(2100 2100-000): Units changed from 1.00 to 5.00 by user XYZ").notes).toEqual([]));
it("classifies kinds",()=>{
 expect(workOrderKind("Stage Deck Piece: 4' x 8'","","")).toBe("stage-deck");
 expect(workOrderKind("Stage: 4' x 8' Section","","")).toBe("stage-deck");
 expect(workOrderKind("Stage Stairs: Five Step Unit","","")).toBe("stage-stairs");
 expect(workOrderKind("Stage Hand Rail","","")).toBe("stage-rail");
 expect(workOrderKind("Stage Skirting (8' long / adjustable height)","","")).toBe("stage-skirt");
 expect(workOrderKind("200amp - 480v Three Phase - Stage","","")).toBe("stage-power");
 expect(workOrderKind("100amp - 208v Three Phase","Acme Co","412")).toBe("room-power");
 expect(workOrderKind("20amp - 120v: Non-Exhibit (25' Extension Cord & Tri Tap)","","")).toBe("room-power");
 expect(workOrderKind("20 amp - 120v: BR/MR FIRST FREE","","")).toBe("room-power");
 expect(workOrderKind("10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)","Acme Co","412")).toBe("exhibitor-power");
 expect(workOrderKind("10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)","","")).toBe("room-power");
 expect(workOrderKind("Engineering Service Desk","","")).toBe("service-desk");
 expect(workOrderKind("Labor - Banner Hang","","")).toBe("banner");
});
// grid helper: title row, header row in shuffled order, a date group row, data rows
it("parses lines, skips CEPAC / cancelled / no-ID",()=>{ /* CGC row kept with notes split; "PAC Ballroom AB" row and Venue "CEPAC (20)" row → skipped.cepac=2; "Cancelled (C)" → skipped.cancelled=1; blank Event ID with desc+units → skipped.noEventId=1 */ });
it("ignores title and group rows",()=>{ /* row ["Friday, December 4, 2026"] and ["ShowPilot"] not counted anywhere */ });
it("dedupes by order and line number",()=>{ /* same Order+Ordered Item Line Number twice → 1 line */ });
it("parses units and skips zero",()=>{ /* "45.00"→45; ""/"0.00" rows skipped */ });
it("returns null for other sheets",()=>expect(parseWorkOrderGrid([["Start Time","End Time","Description","Space"]])).toBeNull());
```
Required headers: `Event ID`, `Description`, `Order Units`, `Venue - Event` (case-insensitive, first 10 rows). Other headers used when present: `Event`, `Space`, `Exhibitor - Order`, `Exhibitor Booth Number`, `Start Date`, `End Date`, `Order`, `Ordered Item Line Number`, `Item Status`, `Item Notes`, `Notes`, `Note`.

- [ ] **Step 2: Run** `bun test src/test/showpilot-work-orders.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** the four functions. Change-log entry regex: `/^Effective \d{2}\/\d{2}\/\d{2} \d{1,2}:\d{2} [AP]M .*? by user \S+/`; text after that match, after a leading ` - `, is a note. Split entries on `(^|\s)- (?=\S)` only at entry starts (`- Effective`, or start of string), so `2pm - 5pm` stays intact: split on `/\s*(?:^|\s)-\s(?=Effective \d{2}\/)/` then handle the tail. Amps from `/(\d+)\s*amp/i`; ≥100 or `/non-exhibit|BR\/MR/i` → room-power. Dates: `M/D/YY` → ISO. Venue CGC iff `/\bCGC\b/i`.
- [ ] **Step 4: Run** same command → PASS.
- [ ] **Step 5: Commit** `feat(showpilot): parse Momentus Work Order Items export`.

### Task 2: Stage order summary

**Files:** Modify `src/lib/showpilot-work-orders.ts`; Test `src/test/showpilot-work-orders.test.ts`

**Interfaces:**
- Produces:
  - `type StageSize={width:number;length:number;heightIn:number;source:"description"|"note";text:string}`
  - `stageSizeFrom(line:WorkOrderLine):StageSize|null`
  - `type StageOrder={decks:number;stairs:number;rails:number;skirts:number;firstDate:string;lastDate:string;sizes:StageSize[];notes:string[]}`
  - `stageOrderSummary(lines:readonly WorkOrderLine[]):StageOrder|null` (null when no stage lines)
  - `deckCountWarning(plannedDecks:number, order:StageOrder):string` (`""` when equal)

- [ ] **Step 1: Failing tests**
```ts
expect(stageSizeFrom(l({description:"Stage Deck Piece: 4' x 8' Stage Size 24x12x32"}))).toMatchObject({width:24,length:12,heightIn:32,source:"description"});
expect(stageSizeFrom(l({description:"Stage Deck Piece: 4' x 8'",notes:["Stage Size: 24x12x32"]}))).toMatchObject({width:24,length:12,heightIn:32,source:"note"});
expect(stageSizeFrom(l({description:"Stage Deck Piece: 12x16x3ft"}))).toMatchObject({width:12,length:16,heightIn:36});
expect(stageSizeFrom(l({description:"Stage Deck Piece: 4' x 8'"}))).toBeNull();          // the deck itself is not a stage size
expect(stageSizeFrom(l({description:"Stage Deck Piece: 4' x 8'",notes:["see diagram 24 x 12"]}))).toBeNull(); // no height → not unambiguous
expect(stageOrderSummary([deck(45),stairs(2),rail(1),skirt(3)])).toMatchObject({decks:45,stairs:2,rails:1,skirts:3});
expect(deckCountWarning(8,{...order,decks:9})).toBe("Plan uses 8 decks; Momentus order has 9.");
expect(deckCountWarning(9,{...order,decks:9})).toBe("");
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Size regex (after the `4' x 8'` deck spec is removed from the text): `/(\d{1,3})\s*x\s*(\d{1,3})\s*x\s*(\d{1,3})\s*(ft|')?/i`; height unit `ft`/`'` → ×12, else inches (reject heights > 60 in). **Step 4: Run** → PASS. **Step 5: Commit** `feat(showpilot): summarize stage orders and size`.

### Task 3: Storage, re-import diff, backup

**Files:** Modify `src/lib/showpilot-work-orders.ts`, `src/lib/showpilot-backup.ts:7`; Test `src/test/showpilot-work-orders.test.ts`

**Interfaces:**
- Produces:
  - `workOrderKey(eventId:string):string` → `"showpilot:work-orders:v1:event-id:"+eventId` (throws unless `/^\d{3,12}$/`)
  - `type SavedWorkOrders={eventId:string;importedAt:string;fileName:string;lines:WorkOrderLine[]}`
  - `loadWorkOrders(eventId:string):SavedWorkOrders|null` / `saveWorkOrders(v:SavedWorkOrders):void` (localStorage, try/catch)
  - `type WorkOrderDiff={added:WorkOrderLine[];removed:WorkOrderLine[];changed:{before:WorkOrderLine;after:WorkOrderLine}[]}` (identity = `order+"#"+lineNo`; changed when units, description, space, booth or notes differ)
  - `diffWorkOrders(before:readonly WorkOrderLine[],after:readonly WorkOrderLine[]):WorkOrderDiff`

- [ ] **Step 1: Failing tests:** key format + rejects `"abc"`; diff detects added/removed/units 1→5; `allow("showpilot:work-orders:v1:event-id:41193")` true in backup (export the existing `allow` helper as `isBackedUpKey` if not exported).
- [ ] **Step 2–4:** Run → FAIL; implement; run → PASS.
- [ ] **Step 5: Commit** `feat(showpilot): store work orders per Event ID with re-import diff`.

### Task 4: Import screen in Events

**Files:** Create `src/components/showpilot-work-orders-import.tsx`; Modify `src/components/showpilot-events-panel.tsx` (render right after `<ShowPilotExhibitorOrdersImport …/>`); Create pure helper `planWorkOrderImport` in `src/lib/showpilot-work-orders.ts`; Test `src/test/showpilot-work-orders.test.ts`

**Interfaces:**
- Consumes: Task 1 `readWorkOrderSheet`, Task 3 `loadWorkOrders/saveWorkOrders/diffWorkOrders`, `PostConShow` from `@/lib/showpilot-postcon`.
- Produces: `planWorkOrderImport(imp:WorkOrderImport, shows:readonly PostConShow[], previous:(id:string)=>SavedWorkOrders|null):{matched:{show:PostConShow;lines:WorkOrderLine[];diff:WorkOrderDiff|null}[];unmatched:{eventId:string;event:string;count:number}[]}`; component `ShowPilotWorkOrdersImport({shows,onSaved}:{shows:readonly PostConShow[];onSaved?:(eventKey:string)=>void})`.

- [ ] **Step 1: Failing tests** for `planWorkOrderImport`: exact Event ID match only (a show with same name but different ID is not matched); `unmatched ids are reported, not saved`; a CEPAC-named show is never matched; `diff` null on first import.
- [ ] **Step 2–4:** Run → FAIL; implement helper; run → PASS.
- [ ] **Step 5: Build the component:** file input (`.xlsx`) labelled "Import Momentus work orders (Excel)"; after reading shows per matched show: name, Event ID, line counts by kind, and for re-imports the added/removed/changed list; skipped counts line ("Left out: N CEPAC, N cancelled, N without Event ID"); unmatched list ("Not in Events yet — import the Event Schedule first"); "Save to N show(s)" button calls `saveWorkOrders` for each matched show then `onSaved(firstShow.key)`. If `readWorkOrderSheet` returns null: "This isn't the Work Order Items 'ShowPilot' export." Hint text: "Momentus → Work Orders → Work Order Items → view ShowPilot → widen Start Date for shows more than 60 days out → export to Excel."
- [ ] **Step 6: Commit** `feat(showpilot): import Momentus work orders into Events`.

### Task 5: Install list

**Files:** Modify `src/lib/showpilot-work-orders.ts`; Create `src/components/showpilot-install-list.tsx`; Modify `src/components/showpilot-events-panel.tsx` (overview section, below the show header card); Test `src/test/showpilot-work-orders.test.ts`

**Interfaces:**
- Produces: `type InstallItem={date:string;space:string;kind:WorkOrderKind;description:string;units:number;notes:string[]}`; `installList(lines:readonly WorkOrderLine[]):{date:string;spaces:{space:string;items:InstallItem[]}[]}[]` (kinds `room-power`,`stage-power`,`service-desk`,`banner`,`other`; sorted by date then space; blank space → `"Room not listed — verify"`); component `ShowPilotInstallList({eventId}:{eventId:string})` with a Print button (`window.print()` on a print-only section, same pattern as `showpilot-week-print`).
- [ ] **Step 1: Failing tests:** excludes exhibitor-power and stage-deck kinds; groups two lines same date/space; blank space label; notes carried.
- [ ] **Step 2–4:** FAIL → implement → PASS. Component shows "No work orders imported for this show" when `loadWorkOrders` is null.
- [ ] **Step 5: Commit** `feat(showpilot): per-show install list from work orders`.

### Task 6: Stage Planner box and Floor Map notes

**Files:** Modify `src/components/deck-planner/planner.tsx` (inside `DeckPlanner`, above the stages), `src/lib/floor-map.ts`, `src/components/floor-map-panel.tsx`, `src/lib/floor-map-pdf.ts` (`drawOverlay`); Test `src/test/showpilot-work-orders.test.ts`, `src/test/floor-map.test.ts`

**Interfaces:**
- Consumes: Task 2 `stageOrderSummary`, `deckCountWarning`; Task 3 `loadWorkOrders`.
- Produces: `workOrderFloorItems(lines:readonly WorkOrderLine[]):{line:OrderLine;notes:string[]}[]` (exhibitor-power only; `line.pre = exhibitor + (booth?" "+booth:"")`, `line.order = order`); `Entry` gains `notes:string[]`; `buildEntries(lines:OrderLine[], notesByOrder?:Map<string,string[]>)` fills it; `placedCsv` adds a "Notes" column; `Draw` gains `noted:boolean`.
- [ ] **Step 1: Failing tests:** `workOrderFloorItems` keeps only exhibitor-power; `buildEntries` with notes map attaches notes; `entries without notes have no badge` (`drawFor(...).noted===false`); existing floor-map tests unchanged.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: UI.** Stage Planner: if `loadWorkOrders(event.eventId)` has stage lines, show box "Momentus stage order": decks/stairs/rails/skirting, dates, each parsed size with its source, or "Size: verify — check email or diagram", plus notes; `deckCountWarning(totalPlannedDecks, order)` shown in amber when non-empty; button "Start stage from this order" only when exactly one size parsed and the event has no saved stage (read `scopedKeys(event).stages` empty), which writes width/length/heightIn into the first stage. Floor Map: when no itemized PDF report is loaded and `loadWorkOrders(targetEventId)` exists, build entries from `workOrderFloorItems`; status says "Booth power from imported Momentus work orders". `drawOverlay` draws a small black "N" marker at a noted booth's top-right; the side list shows each noted booth's notes.
- [ ] **Step 6: Commit** `feat(showpilot): stage order box and booth placement notes`.

### Task 7: Docs, CI, continuity

**Files:** Modify `README.md` (Event Schedule / Floor Maps / Stage sections: one short paragraph "Momentus work orders"); continuity issue #2 comment.
- [ ] **Step 1:** `bun test` → new/updated pure test files pass; no new failures beyond the existing dependency-only ones (baseline 37).
- [ ] **Step 2:** Push `claude`; wait for "ShowPilot standalone checks" run; `check` and `windows-portable` jobs must be `success`.
- [ ] **Step 3:** Comment on issue #2 with run number, commit, what changed, how to export.

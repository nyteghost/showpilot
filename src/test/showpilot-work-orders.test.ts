import {describe,expect,it} from "vitest";
import {parseWorkOrderGrid,splitItemNotes,workOrderKind} from "@/lib/showpilot-work-orders";

// Synthetic Momentus "Work Order Items" export (view "ShowPilot"). Column order
// deliberately differs from the live view to prove headers are found by name.
const HEAD=["Event ID","Event","Venue - Event","Space","Exhibitor - Order","Exhibitor Booth Number",
 "Description","Order Units","Start Date","End Date","Order","Ordered Item Line Number","Item Status","Item Notes","Notes","Note"];
type Row=Partial<Record<(typeof HEAD)[number],string>>;
const row=(r:Row)=>HEAD.map(h=>r[h as keyof Row]??"");
const base:Row={"Event ID":"40001","Event":"Synthetic Expo","Venue - Event":"CGC (10)","Space":"Exhibit Hall B (EXB)",
 "Description":"10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)","Order Units":"1.00",
 "Start Date":"12/04/26","End Date":"12/05/26","Order":"900001","Ordered Item Line Number":"1","Item Status":"Open (O)"};
const grid=(...rows:Row[])=>[["ShowPilot"],HEAD,...rows.map(r=>row({...base,...r}))];

describe("splitItemNotes",()=>{
 it("keeps a plain instruction",()=>
  expect(splitItemNotes("- Service Desk Hours: 2pm - 5pm.")).toEqual({notes:["Service Desk Hours: 2pm - 5pm."],changes:[]}));
 it("splits the human note off a change-log entry",()=>{
  const mixed=splitItemNotes("- Effective 10/23/26 01:07 PM Stage Deck Piece: 4' x 8'(2150 2150-065): Units changed from 4.00 to 9.00 by user ABC - Stage Size: 24x12x32");
  expect(mixed.notes).toEqual(["Stage Size: 24x12x32"]);
  expect(mixed.changes).toHaveLength(1);
  expect(mixed.changes[0]).toMatch(/Units changed from 4\.00 to 9\.00/);
 });
 it("change log only gives no notes",()=>
  expect(splitItemNotes("- Effective 11/19/26 09:07 AM 10 amp - 120v: (x)(2100 2100-000): Units changed from 1.00 to 5.00 by user XYZ").notes).toEqual([]));
 it("keeps several instructions apart",()=>
  expect(splitItemNotes("- Maximum of two banners hung - Banner hanging for visibility.").notes)
   .toEqual(["Maximum of two banners hung - Banner hanging for visibility."]));
 it("handles blank text",()=>expect(splitItemNotes("")).toEqual({notes:[],changes:[]}));
});

describe("workOrderKind",()=>{
 it("classifies every observed CGC item",()=>{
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
  expect(workOrderKind("10amp - 120v: Exhibit (25' Extension Cord & 6-Outlet Power Strip)","","412")).toBe("exhibitor-power");
  expect(workOrderKind("10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)","","")).toBe("room-power");
  expect(workOrderKind("Engineering Service Desk","","")).toBe("service-desk");
  expect(workOrderKind("Labor - Banner Hang","","")).toBe("banner");
  expect(workOrderKind("Banner Installation","","")).toBe("banner");
  expect(workOrderKind("Forklift","","")).toBe("other");
 });
});

describe("parseWorkOrderGrid",()=>{
 it("returns null for other sheets",()=>
  expect(parseWorkOrderGrid([["Start Time","End Time","Description","Space"]])).toBeNull());
 it("reads a line with notes split from the change log",()=>{
  const imp=parseWorkOrderGrid(grid({"Exhibitor - Order":"Acme Co","Exhibitor Booth Number":"412",
   "Item Notes":"- Effective 11/19/26 09:07 AM 10 amp - 120v: (x)(2100 2100-000): Units changed from 1.00 to 2.00 by user XYZ - Back left corner"}))!;
  expect(imp.lines).toHaveLength(1);
  expect(imp.lines[0]).toMatchObject({eventId:"40001",event:"Synthetic Expo",space:"Exhibit Hall B (EXB)",
   exhibitor:"Acme Co",booth:"412",units:1,startDate:"2026-12-04",endDate:"2026-12-05",order:"900001",lineNo:"1",
   status:"Open (O)",notes:["Back left corner"],kind:"exhibitor-power"});
  expect(imp.lines[0]!.changes).toHaveLength(1);
 });
 it("skips CEPAC, cancelled and no-ID lines and counts them",()=>{
  const imp=parseWorkOrderGrid(grid(
   {},
   {"Order":"900002","Space":"PAC Ballroom AB (PACAB)"},
   {"Order":"900003","Venue - Event":"CEPAC (20)"},
   {"Order":"900004","Item Status":"Cancelled (C)"},
   {"Order":"900005","Event ID":""},
  ))!;
  expect(imp.lines.map(l=>l.order)).toEqual(["900001"]);
  expect(imp.skipped).toEqual({cepac:2,cancelled:1,noEventId:1});
 });
 it("ignores title and group rows",()=>{
  const g=grid({});
  g.splice(2,0,["Friday, December 4, 2026"],["Synthetic Expo"]);
  const imp=parseWorkOrderGrid(g)!;
  expect(imp.lines).toHaveLength(1);
  expect(imp.skipped).toEqual({cepac:0,cancelled:0,noEventId:0});
 });
 it("dedupes by order and line number",()=>
  expect(parseWorkOrderGrid(grid({},{}))!.lines).toHaveLength(1));
 it("parses units and skips zero",()=>{
  const imp=parseWorkOrderGrid(grid({"Order units":"x"} as Row,
   {"Order":"900010","Order Units":"45.00","Description":"Stage Deck Piece: 4' x 8'"},
   {"Order":"900011","Order Units":"0.00"},
   {"Order":"900012","Order Units":""}))!;
  expect(imp.lines.map(l=>[l.order,l.units])).toEqual([["900001",1],["900010",45]]);
 });
 it("accepts ISO dates from Excel date cells",()=>
  expect(parseWorkOrderGrid(grid({"Start Date":"2026-12-04"}))!.lines[0]!.startDate).toBe("2026-12-04"));
});

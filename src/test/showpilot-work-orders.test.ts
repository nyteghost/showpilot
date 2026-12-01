import {describe,expect,it,beforeEach} from "vitest";
import {exportWorkBackup} from "@/lib/showpilot-backup";
import {workOrderFloorItems,installList,planWorkOrderImport,diffWorkOrders,loadWorkOrders,saveWorkOrders,workOrderKey,deckCountWarning,parseWorkOrderGrid,splitItemNotes,stageOrderSummary,stageSizeFrom,workOrderKind,type WorkOrderLine} from "@/lib/showpilot-work-orders";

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

const l=(p:Partial<WorkOrderLine>):WorkOrderLine=>({eventId:"40001",event:"Synthetic Expo",space:"Ballroom ABEG (BRABEG)",
 exhibitor:"",booth:"",description:"Stage Deck Piece: 4' x 8'",units:1,startDate:"2026-12-11",endDate:"2026-12-12",
 order:"900100",lineNo:"1",status:"Open (O)",notes:[],changes:[],kind:"stage-deck",...p});

describe("stage orders",()=>{
 it("reads a size written in the description",()=>
  expect(stageSizeFrom(l({description:"Stage Deck Piece: 4' x 8' Stage Size 24x12x32"})))
   .toMatchObject({width:24,length:12,heightIn:32,source:"description"}));
 it("reads a size written in a note",()=>
  expect(stageSizeFrom(l({notes:["Stage Size: 24x12x32"]}))).toMatchObject({width:24,length:12,heightIn:32,source:"note"}));
 it("converts a height in feet",()=>
  expect(stageSizeFrom(l({description:"Stage Deck Piece: 12x16x3ft"}))).toMatchObject({width:12,length:16,heightIn:36}));
 it("never treats the 4x8 deck itself as a stage size",()=>
  expect(stageSizeFrom(l({}))).toBeNull());
 it("ignores a size with no height",()=>
  expect(stageSizeFrom(l({notes:["see diagram 24 x 12"]}))).toBeNull());
 it("rejects an implausible height",()=>
  expect(stageSizeFrom(l({notes:["Stage Size: 24x12x96"]}))).toBeNull());
 it("totals decks, stairs, rails and skirting",()=>{
  const order=stageOrderSummary([l({units:45}),l({kind:"stage-stairs",description:"Stage Stairs: Five Step Unit",units:2,order:"900101"}),
   l({kind:"stage-rail",description:"Stage Hand Rail",order:"900102"}),
   l({kind:"stage-skirt",description:"Stage Skirting",units:3,order:"900103",startDate:"2026-12-10"}),
   l({kind:"room-power",description:"100amp - 208v Three Phase",order:"900104"})]);
  expect(order).toMatchObject({decks:45,stairs:2,rails:1,skirts:3,firstDate:"2026-12-10",lastDate:"2026-12-12",sizes:[]});
 });
 it("is null without stage lines",()=>expect(stageOrderSummary([l({kind:"room-power"})])).toBeNull());
 it("warns when the plan's decks differ from the order",()=>{
  const order=stageOrderSummary([l({units:9})])!;
  expect(deckCountWarning(8,order)).toBe("Plan uses 8 decks; Momentus order has 9.");
  expect(deckCountWarning(9,order)).toBe("");
 });
});

describe("saved work orders",()=>{
 const mem=new Map<string,string>();
 const storage={get length(){return mem.size},key:(i:number)=>[...mem.keys()][i]??null,getItem:(k:string)=>mem.get(k)??null,
  setItem:(k:string,v:string)=>{mem.set(k,v)},removeItem:(k:string)=>{mem.delete(k)},clear:()=>mem.clear()};
 beforeEach(()=>{mem.clear();(globalThis as {localStorage?:unknown}).localStorage=storage;});
 it("keys by Event ID only",()=>{
  expect(workOrderKey("41193")).toBe("showpilot:work-orders:v1:event-id:41193");
  expect(()=>workOrderKey("abc")).toThrow();
 });
 it("saves, loads and is included in work backups",()=>{
  saveWorkOrders({eventId:"40001",importedAt:"2026-12-01T21:00:00Z",fileName:"wo.xlsx",lines:[l({})]});
  expect(loadWorkOrders("40001")?.lines).toHaveLength(1);
  expect(loadWorkOrders("40002")).toBeNull();
  expect(Object.keys(exportWorkBackup(storage).data)).toContain("showpilot:work-orders:v1:event-id:40001");
 });
 it("shows what changed between imports",()=>{
  const before=[l({units:1,order:"900001"}),l({order:"900002"})];
  const after=[l({units:5,order:"900001"}),l({order:"900003"})];
  const diff=diffWorkOrders(before,after);
  expect(diff.added.map(x=>x.order)).toEqual(["900003"]);
  expect(diff.removed.map(x=>x.order)).toEqual(["900002"]);
  expect(diff.changed.map(c=>[c.before.units,c.after.units])).toEqual([[1,5]]);
 });
 it("an unchanged re-import has no differences",()=>
  expect(diffWorkOrders([l({})],[l({changes:["Effective ..."]})])).toEqual({added:[],removed:[],changed:[]}));
});

describe("planWorkOrderImport",()=>{
 const show=(eventId:string,showName="Synthetic Expo",rooms="Hall B")=>({key:"k-"+eventId+showName,eventId,showName,showDate:"2026-12-05",rooms});
 const imp=(lines:WorkOrderLine[])=>({lines,skipped:{cepac:0,cancelled:0,noEventId:0}});
 it("matches exact Event IDs only",()=>{
  const plan=planWorkOrderImport(imp([l({eventId:"40001"})]),[show("40009","Synthetic Expo")],()=>null);
  expect(plan.matched).toEqual([]);
  expect(plan.unmatched).toEqual([{eventId:"40001",event:"Synthetic Expo",count:1}]);
 });
 it("unmatched ids are reported, not saved",()=>{
  const plan=planWorkOrderImport(imp([l({eventId:"40001"}),l({eventId:"40002",order:"9"}),l({eventId:"40002",order:"10"})]),[show("40001")],()=>null);
  expect(plan.matched.map(m=>[m.show.eventId,m.lines.length,m.diff])).toEqual([["40001",1,null]]);
  expect(plan.unmatched.map(u=>[u.eventId,u.count])).toEqual([["40002",2]]);
 });
 it("never matches a CEPAC show record",()=>{
  const plan=planWorkOrderImport(imp([l({})]),[show("40001","Synthetic Gala","Cobb Energy Performing Arts Centre")],()=>null);
  expect(plan.matched).toEqual([]);
 });
 it("compares with the previous import",()=>{
  const prev={eventId:"40001",importedAt:"",fileName:"",lines:[l({units:1})]};
  const plan=planWorkOrderImport(imp([l({units:3})]),[show("40001")],id=>id==="40001"?prev:null);
  expect(plan.matched[0]!.diff?.changed).toHaveLength(1);
 });
});

describe("installList",()=>{
 it("lists room power, stage power, service desk and banners by date and room, not booth power or decks",()=>{
  const list=installList([
   l({kind:"exhibitor-power",description:"10 amp - 120v",booth:"412",exhibitor:"Acme Co",order:"1"}),
   l({kind:"stage-deck",order:"2"}),
   l({kind:"room-power",description:"100amp - 208v Three Phase",space:"Chattahoochee Ballroom (BRFULL)",order:"3"}),
   l({kind:"room-power",description:"200amp - 208v Three Phase",space:"Chattahoochee Ballroom (BRFULL)",order:"4"}),
   l({kind:"service-desk",description:"Engineering Service Desk",space:"Concourse D (CONCD)",notes:["Service Desk Hours: 2pm - 5pm."],startDate:"2026-12-10",order:"5"}),
   l({kind:"banner",description:"Labor - Banner Hang",space:"",order:"6"}),
  ]);
  expect(list.map(d=>d.date)).toEqual(["2026-12-10","2026-12-11"]);
  expect(list[0]!.spaces[0]).toMatchObject({space:"Concourse D (CONCD)",items:[{kind:"service-desk",notes:["Service Desk Hours: 2pm - 5pm."]}]});
  expect(list[1]!.spaces.map(s=>[s.space,s.items.length])).toEqual([["Chattahoochee Ballroom (BRFULL)",2],["Room not listed — verify",1]]);
 });
 it("is empty without install items",()=>expect(installList([l({kind:"stage-deck"})])).toEqual([]));
});

describe("workOrderFloorItems",()=>{
 it("keeps only booth power and carries its notes",()=>{
  const items=workOrderFloorItems([
   l({kind:"exhibitor-power",exhibitor:"Acme Co",booth:"412",units:2,description:"10 amp - 120v: (x)",order:"900200",notes:["Back left corner"]}),
   l({kind:"room-power",order:"900201"}),l({kind:"stage-deck",order:"900202"})]);
  expect(items).toEqual([{line:{pre:"Acme Co 412",units:2,desc:"10 amp - 120v: (x)",order:"900200"},notes:["Back left corner"]}]);
 });
});

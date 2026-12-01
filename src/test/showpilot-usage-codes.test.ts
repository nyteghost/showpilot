import {describe,expect,it} from "vitest";
import {classifyByDescription,classifyEvent,summarizeEvents,usageCode,type EventRow} from "@/lib/work-tools";
import {readShowPilotEventSchedulePages,type ScheduleTextItem} from "@/lib/showpilot-event-schedule";

const row=(usage:string,description:string,p:Partial<EventRow>={}):EventRow=>({
 level:2,usage,description,start:"08:00 AM",end:"05:00 PM",space:"Exhibit Hall B (EXB)",
 date:"2026-12-05",event:"Synthetic Expo",eventId:"40001",...p});

describe("Momentus Usage codes in the ShowPilot - Event Schedule view",()=>{
 it("reads the code from Name (CODE) and from a bare name",()=>{
  expect(usageCode("Move In (IN)")).toBe("IN");
  expect(usageCode("Booking Function (100)")).toBe("100");
  expect(usageCode("Program/Entertainment (PRO)")).toBe("PRO");
  expect(usageCode("No Activity")).toBe("NA");
  expect(usageCode("")).toBe("");
 });

 it("matches the description rules for every function seen in the CGC view",()=>{
  // Usage/description pairs as they appear in Momentus for CGC functions.
  const pairs:[string,string][]=[
   ["No Activity (NA)","Exhibitor Service Desk"],["No Activity (NA)","Banner Hanging"],
   ["Move In (IN)","Sponsor Move-In"],["Move In (IN)","Early - Exhibitor Move In"],["Move In (IN)","Client Arrival"],
   ["Move Out (OUT)","Move-Out"],["Event (EVT)","Event"],["Registration (RS)","VIP Registration"],
   ["Registration (RS)","Queue Lines"],["Doors Open (DRO)","Doors Open"],["Program/Entertainment (PRO)","Program"],
   ["Breakfast (BKF)","Buffet Breakfast"],["Lunch (LUN)","Boxed Lunch"],["Dinner (DIN)","Plated Dinner"],
   ["Reception (RC)","Reception"],["Cash Bar (CB)","Cash Bar"],["Hosted Bar (HB)","Hosted Bar"],
   ["Meeting (MTG)","Meeting"],["Break (BRK)","Ice Delivery"],["Concessions (CON)","Concessions"],
   ["Sound Check (SHK)","Sound Check"],
  ];
  for(const [usage,description] of pairs)
   expect([usage,classifyEvent(row(usage,description))]).toEqual([usage,classifyByDescription(description)]);
 });

 it("never schedules administrative functions as show time",()=>{
  expect(classifyByDescription("Exhibit Service Orders")).toBe("S");
  expect(classifyEvent(row("Exhibit Service Orders (ESO)","Exhibit Service Orders"))).toBeNull();
  expect(classifyEvent(row("Booking Function (100)","Booking Function"))).toBeNull();
 });

 it("No Activity is never show-open time, even with an unfamiliar description",()=>{
  expect(classifyByDescription("Hall Cleaning")).toBe("S");
  expect(classifyEvent(row("No Activity (NA)","Hall Cleaning"))).toBeNull();
  expect(classifyEvent(row("No Activity (NA)","Exhibitor Service Desk"))).toBe("Exmi");
 });

 it("trusts the Usage code when the description alone would mislead",()=>{
  expect(classifyEvent(row("Move In (IN)","Freeman"))).toBe("MI");
  expect(classifyEvent(row("Move Out (OUT)","Freeman"))).toBe("MO");
  expect(classifyEvent(row("Event (EVT)","Holiday Lunch & Learn Expo"))).toBe("S");
  expect(classifyEvent(row("Dinner (DIN)","Awards Gala"))).toBe("Dinner");
  expect(classifyEvent(row("Lunch (LUN)","Chef's Table"))).toBe("Lunch");
  expect(classifyEvent(row("Reception (RC)","Welcome Mixer"))).toBe("Food");
 });

 it("falls back to the description for codes it does not know",()=>{
  expect(classifyEvent(row("Something New (ZZZ)","Move In"))).toBe("MI");
  expect(classifyEvent(row("Something New (ZZZ)","Expo Open"))).toBe("S");
 });

 it("keeps exhibitor service orders out of the summarized schedule",()=>{
  const list=summarizeEvents([
   row("Exhibit Service Orders (ESO)","Exhibit Service Orders",{start:"06:00 AM",end:"11:59 PM"}),
   row("Event (EVT)","Synthetic Expo",{start:"12:00 PM",end:"07:00 PM"}),
  ]);
  expect(list.map(e=>e.code)).toEqual(["S"]);
  expect(list[0]).toMatchObject({start:12*60,end:19*60});
 });
});

const line=(...values:[number,string][]):ScheduleTextItem[]=>values.map(([x,str])=>({str,x,y:500}));
describe("ShowPilot - Event Schedule PDF with Usage",()=>{
 const header=line([80,"Start Time"],[170,"End Time"],[250,"Description"],[390,"Space"],
  [600,"Start Time - Event"],[700,"End Time - Event"],[800,"Event ID"],[880,"Status - Event"],[1010,"Contracted Attendance"],[1120,"Usage"]);
 it("reads a valid Usage value at the far right and ignores anything else there",()=>{
  const rows=readShowPilotEventSchedulePages([[header,
   line([18,"Friday, December 4, 2026"]),line([18,"Synthetic Expo"]),
   line([98,"06:00 AM"],[185,"02:00 PM"],[255,"Banner Hanging"],[397,"Exhibit Hall CD (EXCD)"],[613,"06:00 AM"],[705,"11:59 PM"],[804,"40001"],[884,"Definite (30)"],[1030,"0"],[1125,"No Activity (NA)"]),
   line([98,"02:00 PM"],[185,"05:00 PM"],[255,"Exhibitor Move In"],[397,"Exhibit Hall CD (EXCD)"],[613,"06:00 AM"],[705,"11:59 PM"],[804,"40001"],[884,"Definite (30)"],[1030,"0"],[1125,"12/04/26"]),
  ]]);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({usage:"No Activity (NA)",description:"Banner Hanging",eventId:"40001"});
  expect(rows[1]).toMatchObject({usage:"",description:"Exhibitor Move In"});
 });
 it("still reads a PDF without a Usage column",()=>{
  const old=line([80,"Start Time"],[170,"End Time"],[250,"Description"],[390,"Space"],
   [600,"Start Time - Event"],[700,"End Time - Event"],[800,"Event ID"],[880,"Status - Event"],[1010,"Contracted Attendance"]);
  const rows=readShowPilotEventSchedulePages([[old,line([18,"Friday, December 4, 2026"]),line([18,"Synthetic Expo"]),
   line([98,"02:00 PM"],[185,"05:00 PM"],[255,"Exhibitor Move In"],[397,"Exhibit Hall CD (EXCD)"],[613,"06:00 AM"],[705,"11:59 PM"],[804,"40001"],[884,"Definite (30)"],[1030,"0"])]]);
  expect(rows).toMatchObject([{usage:"",description:"Exhibitor Move In",eventId:"40001"}]);
 });
});

import {describe,expect,it} from "vitest";
import {File as NodeFile} from "node:buffer";
import ExcelJS from "exceljs";
import {readWorkOrderSheet} from "@/lib/showpilot-work-orders";

describe("readWorkOrderSheet (Excel)",()=>{
 it("reads native Excel dates and numbers past column 20 of a grouped export",async()=>{
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet("Sheet1");
  ws.getCell("A1").value="ShowPilot";
  const head=["Bill-To Account - Order","Exhibitor - Order","Exhibitor Booth Number","Order Units","Description","Start Date",
   "Order","Item Status","Event ID","Event","End Date","Department - Work Orders","Department - Order","Department",
   "End Date - Event","Event Manager - Event","Additional Spaces","Space","Space - Order","Item Notes","Notes","Note",
   "Ordered Item Line Number","Venue - Event"];
  ws.getRow(2).values=head;
  ws.getRow(3).values=["Friday, December 4, 2026"];
  const r=(values:Record<string,ExcelJS.CellValue>):ExcelJS.CellValue[]=>head.map(h=>values[h]??null);
  ws.getRow(4).values=r({"Exhibitor - Order":"Acme Co","Exhibitor Booth Number":"412","Order Units":2,
   "Description":"10 amp - 120v: (25' Extension Cord & 6-Outlet Power Strip)","Start Date":new Date(Date.UTC(2026,11,4)),
   "Order":900001,"Item Status":"Open (O)","Event ID":40001,"Event":"Synthetic Expo","Space":"Exhibit Hall B (EXB)",
   "Item Notes":"- Center of the island","Ordered Item Line Number":1,"Venue - Event":"CGC (10)"});
  ws.getRow(5).values=r({"Order Units":1,"Description":"20 amp - 120v: BR/MR FIRST FREE","Order":900002,
   "Item Status":"Open (O)","Event ID":40002,"Space":"PAC Ballroom AB (PACAB)","Venue - Event":"CEPAC (20)"});
  const file=new NodeFile([new Uint8Array(await wb.xlsx.writeBuffer())],"Work Order Items.xlsx") as unknown as File;
  const imp=await readWorkOrderSheet(file);
  expect(imp?.skipped).toEqual({cepac:1,cancelled:0,noEventId:0});
  expect(imp?.lines).toMatchObject([{eventId:"40001",units:2,startDate:"2026-12-04",booth:"412",
   order:"900001",lineNo:"1",notes:["Center of the island"],kind:"exhibitor-power"}]);
 });
});

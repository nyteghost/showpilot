/**
 * Momentus / Ungerboeck "Work Order Items" export (CGC view "ShowPilot").
 * One export per show feeds Stage Planner, Floor Map booth notes and the
 * per-show install list. Pure logic; ExcelJS only turns the sheet into a grid.
 *
 * Accuracy rules: CGC lines only; Event ID is the only link to a show;
 * Momentus' automatic change log is never treated as an instruction.
 */

export type WorkOrderKind="stage-deck"|"stage-stairs"|"stage-rail"|"stage-skirt"|"stage-power"
 |"exhibitor-power"|"room-power"|"service-desk"|"banner"|"other";
export type WorkOrderLine={
 eventId:string;event:string;space:string;exhibitor:string;booth:string;
 description:string;units:number;startDate:string;endDate:string;
 order:string;lineNo:string;status:string;
 /** Human instructions only. */
 notes:string[];
 /** Momentus change-log entries ("Units changed from … by user …"). */
 changes:string[];
 kind:WorkOrderKind;
};
export type WorkOrderImport={lines:WorkOrderLine[];skipped:{cepac:number;cancelled:number;noEventId:number}};

const CHANGE_LOG=/^Effective \d{1,2}\/\d{1,2}\/\d{2,4} \d{1,2}:\d{2} ?[AP]M .*? by user \S+/i;

/** Splits Momentus "Item Notes" into human notes and automatic change-log entries.
 * Entries are only split before "Effective mm/dd/yy", so text such as "2pm - 5pm" stays whole. */
export function splitItemNotes(text:string):{notes:string[];changes:string[]}{
 const notes:string[]=[],changes:string[]=[];
 const clean=(s:string)=>s.replace(/^\s*-\s*/,"").replace(/\s+/g," ").trim();
 for(const raw of text.trim().split(/\s+-\s+(?=Effective \d{1,2}\/\d{1,2}\/\d{2,4}\s)/i)){
  const part=clean(raw);
  if(!part)continue;
  const log=part.match(CHANGE_LOG);
  if(!log){notes.push(part);continue;}
  changes.push(log[0]);
  const rest=clean(part.slice(log[0].length));
  if(rest)notes.push(rest);
 }
 return {notes,changes};
}

/** Item type from the description. 100A+ and Non-Exhibit / BR/MR power are never booth power. */
export function workOrderKind(description:string,exhibitor:string,booth:string):WorkOrderKind{
 const d=description.toLowerCase();
 const amps=Number(d.match(/(\d+)\s*amp/)?.[1]??NaN);
 if(Number.isFinite(amps)){
  if(/\bstage\b/.test(d))return "stage-power";
  if(amps>=100||/non-exhibit|br\/mr/.test(d))return "room-power";
  return exhibitor.trim()||booth.trim()?"exhibitor-power":"room-power";
 }
 if(/^stage\s+stairs|\bstage stairs\b/.test(d))return "stage-stairs";
 if(/\bstage\b.*\bhand ?rail|\bstage rail/.test(d))return "stage-rail";
 if(/\bstage\b.*\bskirt/.test(d))return "stage-skirt";
 if(/^stage\b.*(deck|section)|\bstage deck\b/.test(d))return "stage-deck";
 if(/service desk/.test(d))return "service-desk";
 if(/banner/.test(d))return "banner";
 return "other";
}

const isoDate=(value:string):string=>{
 const v=value.trim();
 const iso=v.match(/^(\d{4})-(\d{2})-(\d{2})/);
 if(iso)return iso[1]+"-"+iso[2]+"-"+iso[3];
 const us=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
 if(!us)return "";
 const year=us[3]!.length===2?2000+Number(us[3]):Number(us[3]);
 return year+"-"+us[1]!.padStart(2,"0")+"-"+us[2]!.padStart(2,"0");
};

const REQUIRED=["event id","description","order units","venue - event"];

/** Rows of cell text → work order lines. Null when this is not the Work Order Items export. */
export function parseWorkOrderGrid(grid:string[][]):WorkOrderImport|null{
 const norm=(s:unknown)=>String(s??"").trim().toLowerCase();
 const headerRow=grid.slice(0,10).findIndex(r=>REQUIRED.every(h=>r.some(c=>norm(c)===h)));
 if(headerRow<0)return null;
 const header=grid[headerRow]!.map(norm);
 const col=(name:string)=>header.indexOf(name);
 const at=(r:string[],name:string)=>{const i=col(name);return i<0?"":String(r[i]??"").trim();};
 const out:WorkOrderLine[]=[];
 const skipped={cepac:0,cancelled:0,noEventId:0};
 const seen=new Set<string>();
 for(const r of grid.slice(headerRow+1)){
  const description=at(r,"description");
  const units=Number(at(r,"order units").replace(/,/g,""));
  // Title, date-group and event-group rows carry no item and no units.
  if(!description||!Number.isFinite(units)||units<=0)continue;
  const space=at(r,"space");
  if(!/\bCGC\b/i.test(at(r,"venue - event"))||/^PAC\b/i.test(space)){skipped.cepac++;continue;}
  if(/cancel/i.test(at(r,"item status"))){skipped.cancelled++;continue;}
  const eventId=at(r,"event id").match(/^\d{3,12}$/)?.[0]??"";
  if(!eventId){skipped.noEventId++;continue;}
  const order=at(r,"order"),lineNo=at(r,"ordered item line number");
  const key=order||lineNo?eventId+"|"+order+"#"+lineNo:r.join("\u0001");
  if(seen.has(key))continue;
  seen.add(key);
  const exhibitor=at(r,"exhibitor - order"),booth=at(r,"exhibitor booth number");
  const {notes,changes}=splitItemNotes([at(r,"item notes"),at(r,"notes"),at(r,"note")]
   .filter(Boolean).map(t=>/^\s*-/.test(t)?t:"- "+t).join(" "));
  out.push({eventId,event:at(r,"event"),space,exhibitor,booth,description,units,
   startDate:isoDate(at(r,"start date")),endDate:isoDate(at(r,"end date")),
   order,lineNo,status:at(r,"item status"),notes,changes,
   kind:workOrderKind(description,exhibitor,booth)});
 }
 return {lines:out,skipped};
}

/** Reads the first sheet of an .xlsx export into a grid and parses it. */
export async function readWorkOrderSheet(file:File):Promise<WorkOrderImport|null>{
 const module=await import("exceljs");
 const ExcelJS=module.default??module;
 const wb=new ExcelJS.Workbook();
 await wb.xlsx.load(await file.arrayBuffer());
 const ws=wb.worksheets[0];
 if(!ws)return null;
 const text=(v:unknown):string=>{
  if(v instanceof Date)return Number.isFinite(v.getTime())?v.toISOString().slice(0,10):"";
  if(v&&typeof v==="object"){
   if("result" in v)return text((v as {result:unknown}).result);
   if("richText" in v&&Array.isArray((v as {richText:unknown[]}).richText))
    return (v as {richText:{text:string}[]}).richText.map(x=>x.text).join("");
   if("text" in v)return String((v as {text:unknown}).text??"");
  }
  return v===null||v===undefined?"":String(v);
 };
 const width=Math.min(80,Math.max(1,ws.columnCount));
 const grid:string[][]=[];
 ws.eachRow({includeEmpty:true},row=>{
  grid.push(Array.from({length:width},(_,c)=>text(row.getCell(c+1).value).trim()));
 });
 return parseWorkOrderGrid(grid);
}

// ---------- stage orders ----------
export type StageSize={width:number;length:number;heightIn:number;source:"description"|"note";text:string};
const SIZE=/(\d{1,3})\s*[x×]\s*(\d{1,3})\s*[x×]\s*(\d{1,3}(?:\.\d+)?)\s*(ft|feet|'|in|")?/gi;
const sizeIn=(text:string):Omit<StageSize,"source">|null=>{
 // The 4' x 8' deck is the piece being ordered, never the stage size.
 const t=text.replace(/\b4\s*'?\s*[x×]\s*8\s*'?(?!\s*[x×])/gi," ");
 const found=[...t.matchAll(SIZE)].map(m=>{
  const height=Number(m[3]),unit=(m[4]??"").toLowerCase();
  const heightIn=unit==="ft"||unit==="feet"||unit==="'"?height*12:height;
  return {width:Number(m[1]),length:Number(m[2]),heightIn,text:m[0].trim()};
 }).filter(s=>s.width>0&&s.length>0&&s.heightIn>0&&s.heightIn<=60);
 const distinct=[...new Map(found.map(s=>[s.width+"x"+s.length+"x"+s.heightIn,s])).values()];
 return distinct.length===1?distinct[0]!:null;
};
/** A stage size only when Momentus states exactly one W x L x H; otherwise null ("verify"). */
export function stageSizeFrom(line:WorkOrderLine):StageSize|null{
 const fromDescription=sizeIn(line.description);
 if(fromDescription)return {...fromDescription,source:"description"};
 const fromNote=sizeIn(line.notes.join(" • "));
 return fromNote?{...fromNote,source:"note"}:null;
}
export type StageOrder={decks:number;stairs:number;rails:number;skirts:number;firstDate:string;lastDate:string;sizes:StageSize[];notes:string[]};
const STAGE_KINDS=new Set<WorkOrderKind>(["stage-deck","stage-stairs","stage-rail","stage-skirt"]);
export function stageOrderSummary(lines:readonly WorkOrderLine[]):StageOrder|null{
 const stage=lines.filter(l=>STAGE_KINDS.has(l.kind));
 if(!stage.length)return null;
 const sum=(kind:WorkOrderKind)=>stage.filter(l=>l.kind===kind).reduce((n,l)=>n+l.units,0);
 const dates=stage.flatMap(l=>[l.startDate,l.endDate]).filter(Boolean).sort();
 const sizes=new Map<string,StageSize>();
 for(const l of stage){const s=stageSizeFrom(l);if(s)sizes.set(s.width+"x"+s.length+"x"+s.heightIn,s);}
 return {decks:sum("stage-deck"),stairs:sum("stage-stairs"),rails:sum("stage-rail"),skirts:sum("stage-skirt"),
  firstDate:dates[0]??"",lastDate:dates.at(-1)??"",sizes:[...sizes.values()],
  notes:[...new Set(stage.flatMap(l=>l.notes))]};
}
export function deckCountWarning(plannedDecks:number,order:StageOrder):string{
 return plannedDecks===order.decks?"":"Plan uses "+plannedDecks+" decks; Momentus order has "+order.decks+".";
}

// ---------- storage & re-import diff ----------
export type SavedWorkOrders={eventId:string;importedAt:string;fileName:string;lines:WorkOrderLine[]};
export function workOrderKey(eventId:string):string{
 const id=eventId.trim();
 if(!/^\d{3,12}$/.test(id))throw new Error("Work orders are saved only under a real Event ID.");
 return "showpilot:work-orders:v1:event-id:"+id;
}
export function loadWorkOrders(eventId:string):SavedWorkOrders|null{
 try{
  if(!/^\d{3,12}$/.test(eventId.trim()))return null;
  const raw=globalThis.localStorage?.getItem(workOrderKey(eventId));
  if(!raw)return null;
  const v=JSON.parse(raw) as SavedWorkOrders;
  return v&&v.eventId===eventId.trim()&&Array.isArray(v.lines)?v:null;
 }catch{return null;}
}
export function saveWorkOrders(value:SavedWorkOrders):void{
 globalThis.localStorage?.setItem(workOrderKey(value.eventId),JSON.stringify(value));
}
export type WorkOrderDiff={added:WorkOrderLine[];removed:WorkOrderLine[];changed:{before:WorkOrderLine;after:WorkOrderLine}[]};
const identity=(l:WorkOrderLine)=>l.order+"#"+l.lineNo;
const fingerprint=(l:WorkOrderLine)=>JSON.stringify([l.units,l.description,l.space,l.booth,l.notes]);
export function diffWorkOrders(before:readonly WorkOrderLine[],after:readonly WorkOrderLine[]):WorkOrderDiff{
 const old=new Map(before.map(l=>[identity(l),l]));
 const now=new Map(after.map(l=>[identity(l),l]));
 return {
  added:after.filter(l=>!old.has(identity(l))),
  removed:before.filter(l=>!now.has(identity(l))),
  changed:after.flatMap(l=>{const b=old.get(identity(l));return b&&fingerprint(b)!==fingerprint(l)?[{before:b,after:l}]:[];}),
 };
}

// ---------- import review ----------
type ImportShow={key:string;eventId:string;showName:string;showDate:string;rooms:string;startDate?:string};
export type WorkOrderImportPlan<S extends ImportShow=ImportShow>={
 matched:{show:S;lines:WorkOrderLine[];diff:WorkOrderDiff|null}[];
 unmatched:{eventId:string;event:string;count:number}[];
};
/** Groups lines by Event ID and attaches them only to a saved CGC show with that exact ID. */
export function planWorkOrderImport<S extends ImportShow>(imp:WorkOrderImport,shows:readonly S[],
 previous:(eventId:string)=>SavedWorkOrders|null):WorkOrderImportPlan<S>{
 const byId=new Map<string,WorkOrderLine[]>();
 for(const line of imp.lines)byId.set(line.eventId,[...(byId.get(line.eventId)??[]),line]);
 const plan:WorkOrderImportPlan<S>={matched:[],unmatched:[]};
 for(const [eventId,lines] of byId){
  const candidates=shows.filter(s=>s.eventId.trim()===eventId&&
   !/\b(?:CEPAC|Cobb Energy|Performing Arts)\b/i.test(s.showName+" "+s.rooms));
  if(candidates.length!==1){plan.unmatched.push({eventId,event:lines[0]!.event,count:lines.length});continue;}
  const prev=previous(eventId);
  plan.matched.push({show:candidates[0]!,lines,diff:prev?diffWorkOrders(prev.lines,lines):null});
 }
 return plan;
}

// ---------- per-show install list ----------
export type InstallItem={date:string;space:string;kind:WorkOrderKind;description:string;units:number;notes:string[]};
const INSTALL_KINDS=new Set<WorkOrderKind>(["room-power","stage-power","service-desk","banner","other"]);
export const UNLISTED_ROOM="Room not listed — verify";
/** Everything the crew installs that is not booth power or the stage build, by date then room. */
export function installList(lines:readonly WorkOrderLine[]):{date:string;spaces:{space:string;items:InstallItem[]}[]}[]{
 const byDate=new Map<string,Map<string,InstallItem[]>>();
 for(const l of lines){
  if(!INSTALL_KINDS.has(l.kind))continue;
  const date=l.startDate||"Date not listed";
  const space=l.space.trim()||UNLISTED_ROOM;
  const rooms=byDate.get(date)??new Map<string,InstallItem[]>();
  rooms.set(space,[...(rooms.get(space)??[]),{date,space,kind:l.kind,description:l.description,units:l.units,notes:l.notes}]);
  byDate.set(date,rooms);
 }
 const roomOrder=(a:string,b:string)=>(a===UNLISTED_ROOM?1:0)-(b===UNLISTED_ROOM?1:0)||a.localeCompare(b);
 return [...byDate].sort(([a],[b])=>a.localeCompare(b)).map(([date,rooms])=>({date,
  spaces:[...rooms].sort(([a],[b])=>roomOrder(a,b)).map(([space,items])=>({space,items}))}));
}

// ---------- floor map ----------
/** Booth power lines in the Floor Map's order-line shape, with their placement notes. */
export function workOrderFloorItems(lines:readonly WorkOrderLine[]):{line:{pre:string;units:number;desc:string;order:string};notes:string[]}[]{
 return lines.filter(l=>l.kind==="exhibitor-power").map(l=>({
  line:{pre:[l.exhibitor.trim(),l.booth.trim()].filter(Boolean).join(" "),units:l.units,desc:l.description,order:l.order},
  notes:l.notes}));
}

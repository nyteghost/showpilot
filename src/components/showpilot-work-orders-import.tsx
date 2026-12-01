import {useRef,useState} from "react";
import {ClipboardList,UploadCloud} from "lucide-react";
import {Button} from "@/components/ui/button";
import type {PostConShow} from "@/lib/showpilot-postcon";
import {loadWorkOrders,planWorkOrderImport,readWorkOrderSheet,saveWorkOrders,
 type WorkOrderImport,type WorkOrderImportPlan,type WorkOrderKind,type WorkOrderLine} from "@/lib/showpilot-work-orders";

const KIND_LABEL:Record<WorkOrderKind,string>={
 "stage-deck":"stage decks","stage-stairs":"stage stairs","stage-rail":"stage rails","stage-skirt":"stage skirting",
 "stage-power":"stage power","exhibitor-power":"booth power","room-power":"room power",
 "service-desk":"service desk","banner":"banners","other":"other",
};
const lineText=(l:WorkOrderLine)=>l.units+" × "+l.description+(l.booth?" · booth "+l.booth:l.space?" · "+l.space:"");
function kindCounts(lines:readonly WorkOrderLine[]):string{
 const n=new Map<WorkOrderKind,number>();
 for(const l of lines)n.set(l.kind,(n.get(l.kind)??0)+1);
 return [...n].map(([k,c])=>c+" "+KIND_LABEL[k]).join(", ");
}

/** Import of the Momentus Work Order Items "ShowPilot" export (Excel). Lines are
 * saved only under a saved CGC show with the same Event ID, after review. */
export function ShowPilotWorkOrdersImport({shows,onSaved}:{shows:readonly PostConShow[];onSaved?:(eventKey:string)=>void}){
 const picker=useRef<HTMLInputElement>(null);
 const [fileName,setFileName]=useState("");
 const [imp,setImp]=useState<WorkOrderImport|null>(null);
 const [plan,setPlan]=useState<WorkOrderImportPlan<PostConShow>|null>(null);
 const [status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const read=async(file:File)=>{
  setBusy(true);setStatus("");setPlan(null);setImp(null);setFileName(file.name);
  try{
   const parsed=await readWorkOrderSheet(file);
   if(!parsed){setStatus("This isn't the Work Order Items \"ShowPilot\" export. It needs the Event ID, Description, Order Units and Venue - Event columns.");return;}
   setImp(parsed);
   setPlan(planWorkOrderImport(parsed,shows,loadWorkOrders));
  }catch(e){setStatus("Could not read this workbook: "+(e instanceof Error?e.message:String(e)).slice(0,200));}
  finally{setBusy(false);}
 };
 const save=()=>{
  if(!plan?.matched.length)return;
  const importedAt=new Date().toISOString();
  try{
   for(const m of plan.matched)saveWorkOrders({eventId:m.show.eventId,importedAt,fileName,lines:m.lines});
  }catch(e){setStatus("Work orders could not be saved: "+(e instanceof Error?e.message:String(e)));return;}
  setStatus("Saved work orders for "+plan.matched.length+" show"+(plan.matched.length===1?"":"s")+". Open a show's Stage Planner, Floor Maps or install list to use them.");
  const first=plan.matched[0]!.show.key;
  setPlan(null);setImp(null);
  onSaved?.(first);
 };
 const skipped=imp?.skipped;
 return <section className="rounded-xl border p-4 space-y-3" aria-label="Import Momentus work orders">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div>
    <h3 className="flex items-center gap-2 font-semibold"><ClipboardList size={18}/> Import Momentus work orders (Excel)</h3>
    <p className="mt-1 text-xs text-muted-foreground">Momentus → Work Orders → Work Order Items → view <strong>ShowPilot</strong> → export to Excel. For a show more than 60 days out, widen the Start Date filter first. Stage orders go to the Stage Planner, booth power and its notes to Floor Maps, and room power, service desk and banners to the show's install list. Only CGC lines are kept and lines are matched by exact Event ID.</p>
   </div>
   <Button type="button" variant="outline" disabled={busy} onClick={()=>picker.current?.click()}>
    <UploadCloud size={16}/>{busy?"Reading…":"Choose Excel export"}
   </Button>
   <input ref={picker} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void read(f);}}/>
  </div>
  {skipped&&(skipped.cepac+skipped.cancelled+skipped.noEventId>0)&&<p className="text-xs text-muted-foreground">
   Left out: {skipped.cepac} not at CGC (CEPAC or no venue), {skipped.cancelled} cancelled, {skipped.noEventId} without an Event ID.
  </p>}
  {plan&&<div className="space-y-3">
   {plan.matched.map(m=><div key={m.show.key} className="rounded-lg border p-3 text-sm space-y-1">
    <p className="font-semibold">{m.show.showName} · #{m.show.eventId}</p>
    <p className="text-xs text-muted-foreground">{m.lines.length} line{m.lines.length===1?"":"s"}: {kindCounts(m.lines)}</p>
    {m.diff&&(m.diff.added.length+m.diff.removed.length+m.diff.changed.length===0
     ?<p className="text-xs">Same as the last import.</p>
     :<ul className="text-xs list-disc pl-5">
      {m.diff.added.map(x=><li key={"a"+x.order+x.lineNo}>Added: {lineText(x)}</li>)}
      {m.diff.removed.map(x=><li key={"r"+x.order+x.lineNo}>Removed: {lineText(x)}</li>)}
      {m.diff.changed.map(c=><li key={"c"+c.after.order+c.after.lineNo}>Changed: {lineText(c.before)} → {lineText(c.after)}</li>)}
     </ul>)}
   </div>)}
   {plan.unmatched.length>0&&<div className="rounded-lg border border-amber-500/50 p-3 text-xs space-y-1">
    <p className="font-semibold">Not in Events yet — import the Event Schedule first. Nothing is saved for these:</p>
    <ul className="list-disc pl-5">{plan.unmatched.map(u=><li key={u.eventId}>{u.event||"Unnamed event"} · #{u.eventId} ({u.count} line{u.count===1?"":"s"})</li>)}</ul>
   </div>}
   {plan.matched.length>0
    ?<Button type="button" onClick={save}>Save to {plan.matched.length} show{plan.matched.length===1?"":"s"}</Button>
    :<p className="text-xs">No lines match a saved CGC show.</p>}
  </div>}
  {status&&<p className="text-sm" role="status">{status}</p>}
 </section>;
}

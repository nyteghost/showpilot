import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {Plug,Printer} from "lucide-react";
import {Button} from "@/components/ui/button";
import {installList,loadWorkOrders,type InstallItem} from "@/lib/showpilot-work-orders";

const KIND:Record<InstallItem["kind"],string>={
 "room-power":"Power","stage-power":"Stage power","service-desk":"Service desk","banner":"Banner","other":"Other",
 "stage-deck":"Stage","stage-stairs":"Stage","stage-rail":"Stage","stage-skirt":"Stage","exhibitor-power":"Booth power",
};
const fmt=(iso:string)=>/^\d{4}-\d{2}-\d{2}$/.test(iso)
 ?new Date(iso+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"}):iso;

/** Room power, stage power, service desk and banners for one show, from its imported Momentus work orders. */
export function ShowPilotInstallList({eventId,showName}:{eventId:string;showName:string}){
 const saved=loadWorkOrders(eventId);
 const days=saved?installList(saved.lines):[];
 const [printing,setPrinting]=useState(false);
 useEffect(()=>{
  if(!printing)return;
  const done=()=>setPrinting(false);
  window.addEventListener("afterprint",done);
  const timer=window.setTimeout(()=>window.print(),120);
  return ()=>{window.clearTimeout(timer);window.removeEventListener("afterprint",done);};
 },[printing]);
 if(!saved)return <p className="rounded-xl border p-4 text-sm text-muted-foreground">No Momentus work orders imported for this show yet. Use "Import Momentus work orders (Excel)" above.</p>;
 const body=<>
  {days.length===0&&<p className="text-sm">No room power, stage power, service desk or banner orders for this show.</p>}
  {days.map(d=><div key={d.date} className="space-y-1">
   <h4 className="font-semibold">{fmt(d.date)}</h4>
   {d.spaces.map(s=><div key={s.space} className="pl-2">
    <p className="text-sm font-medium">{s.space}</p>
    <ul className="list-disc pl-6 text-sm">
     {s.items.map((it,i)=><li key={i}>
      <span className="font-medium">{KIND[it.kind]}:</span> {it.units} × {it.description}
      {it.notes.map((n,j)=><p key={j} className="text-muted-foreground">Note: {n}</p>)}
     </li>)}
    </ul>
   </div>)}
  </div>)}
 </>;
 return <div className="space-y-3 rounded-xl border p-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div className="flex items-center gap-2"><Plug size={17}/><h3 className="font-semibold">Install list (Momentus work orders)</h3></div>
   {days.length>0&&<Button type="button" variant="outline" size="sm" onClick={()=>setPrinting(true)}><Printer size={15}/> Print</Button>}
  </div>
  <p className="text-xs text-muted-foreground">Imported {new Date(saved.importedAt).toLocaleString()} from {saved.fileName}. Booth power is on Floor Maps and stage decks are in the Stage Planner.</p>
  {body}
  {printing&&createPortal(<section className="sp-install-print-sheet" aria-label="Printable install list">
   <h1>COBB GALLERIA CENTRE — Install list</h1>
   <p>{showName} · Event #{eventId} · from Momentus work orders imported {new Date(saved.importedAt).toLocaleString()}</p>
   {body}
  </section>,document.body)}
 </div>;
}

import {useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {BookOpen,CalendarRange,Save,Search,ClipboardCheck,CalendarClock,FolderOpen,Layers,Map as MapIcon} from "lucide-react";
import {Button} from "@/components/ui/button";
import {ShowPilotEventDocuments} from "@/components/showpilot-event-documents";
import {ShowPilotEventZipImport} from "@/components/showpilot-event-zip-import";
import {ShowPilotExhibitorOrdersImport} from "@/components/showpilot-exhibitor-orders-import";
import {ShowPilotWorkOrdersImport} from "@/components/showpilot-work-orders-import";
import {ShowPilotInstallList} from "@/components/showpilot-install-list";
import {PreConPanel} from "@/components/showpilot-precon-panel";
import {PostConPanel} from "@/components/showpilot-postcon-panel";
import {decodePreCon,type PreConDraft} from "@/lib/showpilot-precon";
import {loadDurableShowCatalog,loadPostConShows,type PostConShow} from "@/lib/showpilot-postcon";
import type {PostConReport} from "@/lib/showpilot-memory-bridge";
import {parseZipSchedule,type ZipScheduleEvidence} from "@/lib/showpilot-zip-schedule";
import {linkedMapDocuments} from "@/lib/showpilot-floor-map-events";
import {ShowPilotWhy} from "@/components/showpilot-why";
import {roomsFromSavedEventSchedule,type ScheduleRoomCitation} from "@/lib/showpilot-event-provenance";
import {activitiesFromReviewProject} from "@/lib/showpilot-today-sources";

const noteTitle=(show:PostConShow)=>"Event Notes: "+show.key.slice(0,110);
const matches=(eventId:string,name:string,show:PostConShow)=>
 (!!show.eventId&&!!eventId&&show.eventId===eventId)||
 name.trim().toLowerCase()===show.showName.trim().toLowerCase();
const preFields=[["overview","Pre-show overview"],["staffing","Staffing and engineering"],["stage","Stage and deck"],["floor","Floor map and utilities"],["followUp","Decisions and follow-ups"]] as const;
const postFields=[["wentWell","What went well"],["issues","Issues and outcomes"],["staffing","Staffing lessons"],["stage","Stage notes"],["floor","Floor-map improvements"],["followUp","Follow-ups"]] as const;

type EventSection="overview"|"documents"|"precon"|"postcon"|"stage"|"floor";
export function ShowPilotEventsPanel({active=true,stagePlanner,floorMaps,openEventRequest}:{active?:boolean;stagePlanner?:(show:PostConShow)=>ReactNode;floorMaps?:(files:File[],eventId:string)=>ReactNode;openEventRequest?:{key:string;section:"documents"|"overview";revision:number}|null}){
 const bridge=window.showpilotMemory;
 const [shows,setShows]=useState<PostConShow[]>(()=>loadPostConShows());
 const [selectedKey,setSelectedKey]=useState("");
 const [search,setSearch]=useState("");
 const [noteText,setNoteText]=useState("");
 const [noteId,setNoteId]=useState("");
 const [notesDirty,setNotesDirty]=useState(false);
 const [saving,setSaving]=useState(false);
 const [precon,setPrecon]=useState<PreConDraft|null>(null);
 const [postcon,setPostcon]=useState<PostConReport|null>(null);
 const [zipSchedule,setZipSchedule]=useState<ZipScheduleEvidence|null>(null);
 const [scheduleRooms,setScheduleRooms]=useState<ScheduleRoomCitation[]>([]);
 const [scheduleRevision,setScheduleRevision]=useState(0);
 const [floorFiles,setFloorFiles]=useState<File[]>([]);
 const [message,setMessage]=useState("");
 const [section,setSection]=useState<EventSection>("overview");
 const [filesRevision,setFilesRevision]=useState(0);
 const lastOpenRequest=useRef(0);
 const [visited,setVisited]=useState<EventSection[]>([]);
 const selectSection=(next:EventSection)=>{
  setSection(next);
  setVisited(v=>v.includes(next)?v:[...v,next]);
 };
 const imported=(key:string,summary?:{maps:number;duplicateMaps:number})=>{
  setSelectedKey(key);setFilesRevision(v=>v+1);selectSection("documents");
  // Event ID association and document storage happen inside the ZIP
  // importer. The same saved floor plan is available here and in Floor Maps.
  setMessage(summary?.maps
   ?"Event ZIP imported. "+summary.maps+" new floor map(s) attached to this Event ID."+
    (summary.duplicateMaps?" "+summary.duplicateMaps+" identical duplicate(s) skipped.":"")+
    " Open Floor Maps to view the saved plan."
   :"Event ZIP imported. The documents are stored locally under this show.");
 };
 const show=shows.find(s=>s.key===selectedKey);
 useEffect(()=>{
  const listener=()=>setScheduleRevision(n=>n+1);
  window.addEventListener("showpilot:schedule-autosaved",listener);
  return ()=>window.removeEventListener("showpilot:schedule-autosaved",listener);
 },[]);
 useEffect(()=>{
  let live=true;setScheduleRooms([]);
  if(!show?.eventId||!/^\d{3,12}$/.test(show.eventId))return;
  void window.showpilotScheduleSession?.load().then(snapshot=>{
   if(!live||!snapshot)return;
   const rows=activitiesFromReviewProject(snapshot.project).acceptedRows;
   setScheduleRooms(roomsFromSavedEventSchedule(rows,show.eventId));
  }).catch(()=>{if(live)setScheduleRooms([])});
  return ()=>{live=false};
 },[show?.key,show?.eventId,scheduleRevision]);
 // A Today card can target an Events record before this tab is mounted.
 // The request is passed as state, so no navigation event is lost.
 useEffect(()=>{
  if(!active||!openEventRequest||lastOpenRequest.current===openEventRequest.revision)return;
  if(!shows.some(s=>s.key===openEventRequest.key))return;
  if(notesDirty&&selectedKey!==openEventRequest.key&&
    !window.confirm("Open another event? Unsaved general notes will be lost.")){
   lastOpenRequest.current=openEventRequest.revision;return;
  }
  lastOpenRequest.current=openEventRequest.revision;
  if(selectedKey!==openEventRequest.key){
   setSelectedKey(openEventRequest.key);setNoteText("");setNoteId("");
   setNotesDirty(false);setPrecon(null);setPostcon(null);setFloorFiles([]);
  }
  setSearch("");selectSection(openEventRequest.section);
 },[active,openEventRequest,shows,notesDirty,selectedKey]);
 const openFloorMaps=async()=>{
  selectSection("floor");
  if(!show||!bridge||!floorMaps)return;
  try{
   const files=await bridge.eventFileList(show.key);
   const {layouts,reports}=linkedMapDocuments(files);
   // The ZIP is already saved in the Events vault. Pass its real layout and
   // itemized report PDFs to Floor Maps without requiring another upload.
   const selected=[...layouts.slice(0,1),...reports.slice(0,6)];
   const inputs=await Promise.all(selected.map(async item=>{
    const data=await bridge.eventFileRead(item.id);
    return new File([new Uint8Array(data.bytes)],data.name,{type:item.extension==="pdf"?"application/pdf":"image/"+item.extension});
   }));
   setFloorFiles(inputs);
  }catch(e){setMessage("Unable to load the event's attached floor plan: "+String(e));}
 };
 const visible=useMemo(()=>shows.filter(s=>
  (s.showName+" "+s.eventId+" "+s.rooms+" "+s.showDate).toLowerCase().includes(search.toLowerCase())
 ),[shows,search]);
 useEffect(()=>{
  let live=true;
  const refresh=()=>void loadDurableShowCatalog()
   .then(data=>{if(live)setShows(data)})
   .catch(e=>{if(live)setMessage("Unable to load the event catalog: "+String(e))});
  refresh();
  window.addEventListener("showpilot:postcon-catalog",refresh);
  return ()=>{live=false;window.removeEventListener("showpilot:postcon-catalog",refresh)};
 },[]);
 useEffect(()=>{
  if(!active||!show||!bridge)return;
  let live=true;
  const selected=show;
  void Promise.all([bridge.list("Event Notes:"),bridge.list("Pre-Con:"),bridge.postConList()])
   .then(async ([notes,preNotes,postReports])=>{
    if(!live)return;
    const own=notes.find(n=>n.title===noteTitle(selected));
    const original=own?await bridge.read(own.id):null;
    if(live&&!notesDirty){setNoteText(original?.content??"");setNoteId(own?.id??"");}
    let loaded:PreConDraft|null=null;
    for(const note of preNotes.filter(n=>n.title.startsWith("Pre-Con:"))){
     try{
      const draft=decodePreCon((await bridge.read(note.id)).content);
      if(matches(draft.eventId,draft.showName,selected)){loaded=draft;break;}
     }catch{/* Unrelated or invalid note; preserve other show details. */}
    }
    if(live){setPrecon(loaded);setPostcon(postReports.find(r=>matches(r.eventId,r.showName,selected))??null);}
   }).catch(e=>{if(live)setMessage("Unable to load this show's linked notes: "+String(e))});
  return ()=>{live=false};
 },[selectedKey,active,bridge,section]);
 useEffect(()=>{
  if(!bridge||!selectedKey){setZipSchedule(null);return;}
  let live=true;setZipSchedule(null);
  void bridge.list("ZIP Schedule:").then(async notes=>{
   const prefix="ZIP Schedule: "+selectedKey+" · ";
   const newest=notes.filter(n=>n.title.startsWith(prefix)).sort((a,b)=>b.modified.localeCompare(a.modified))[0];
   if(!newest)return;
   const raw=await bridge.read(newest.id);
   if(live)setZipSchedule(parseZipSchedule(raw.content));
  }).catch(e=>{if(live)setMessage("Could not read saved ZIP schedule evidence: "+String(e));});
  return ()=>{live=false};
 },[bridge,selectedKey,filesRevision]);
 const choose=(key:string)=>{
  if(notesDirty&&!window.confirm("Switch events? Unsaved general notes will be lost."))return;
  setSelectedKey(key);setFloorFiles([]);setNoteText("");setNoteId("");setNotesDirty(false);
  setPrecon(null);setPostcon(null);setMessage("");
 };
 const saveNote=async()=>{
  if(!bridge||!show||!noteText.trim()||saving)return;
  setSaving(true);setMessage("");
  try{
   if(noteId)await bridge.edit(noteId,noteText);
   else{
    const saved=await bridge.save({category:"Recurring Events",title:noteTitle(show),content:noteText});
    setNoteId(saved.id);
   }
   setNotesDirty(false);setMessage("General event notes saved to ShowPilot's private SQLite memory and JSON backups.");
  }catch(e){setMessage("Event notes could not be saved: "+(e instanceof Error?e.message:String(e)));}
  finally{setSaving(false)}
 };
 return <section className="space-y-4" aria-label="Events">
  <div className="rounded-xl border p-4 space-y-3">
   <div className="flex gap-2 items-start"><CalendarRange size={22}/><div>
    <h2 className="text-lg font-semibold">Events — central show records</h2>
    <p className="text-sm text-muted-foreground">Choose a CGC event or import an event ZIP. Manage its work orders, EOCs, diagrams, Pre-Con preparation and Post-Con lessons in one workspace.</p>
   </div></div>
   <div className="grid gap-3 md:grid-cols-3">
    <label className="text-sm font-semibold">Search shows
     <span className="relative mt-1 block"><Search size={15} className="absolute left-2 top-2.5 text-muted-foreground"/>
      <input value={search} onChange={e=>setSearch(e.target.value)}
       placeholder="Search by show name, event ID or room…"
       className="w-full rounded border bg-background py-2 pl-8 pr-2 font-normal"/>
     </span>
    </label>
    <label className="text-sm font-semibold md:col-span-2">Show
     <select className="mt-1 w-full rounded border bg-background p-2 font-normal" value={selectedKey}
      onChange={e=>choose(e.target.value)}>
      <option value="">Choose an imported CGC event…</option>
      {visible.map(s=><option key={s.key} value={s.key}>{s.startDate??s.showDate} · {s.showName}{s.eventId?" · #"+s.eventId:""}</option>)}
     </select>
    </label>
   </div>
   <p className="text-xs text-muted-foreground">{shows.length} saved CGC show{shows.length===1?"":"s"}. Events imported from ShowPilot Event Schedule or event ZIPs are saved in SQLite and remain available after software updates.</p>
  </div>
  <ShowPilotEventZipImport shows={shows} selectedKey={selectedKey} onImported={imported} active={active}/>
  <ShowPilotExhibitorOrdersImport shows={shows} onSaved={key=>{
   setSelectedKey(key);setFilesRevision(n=>n+1);selectSection("documents");
   setMessage("Exhibitor Work Orders saved under the matching Event ID.");
  }}/>
  <ShowPilotWorkOrdersImport shows={shows} onSaved={key=>{
   setSelectedKey(key);setFilesRevision(n=>n+1);selectSection("overview");
  }}/>
  <div className="flex flex-wrap gap-2 rounded-lg border p-2" role="tablist" aria-label="Events sections">
   {([
    ["overview","Overview & notes",BookOpen],
    ["documents","Event documents",FolderOpen],
    ["precon","Pre-Con Notes",CalendarClock],
    ["postcon","Post-Con Reports",ClipboardCheck],
    ["stage","Stage & Deck Planner",Layers],
    ["floor","Floor Maps",MapIcon]
   ] as const).map(([id,title,Icon])=>
    <button key={id} role="tab" aria-selected={section===id} type="button" onClick={()=>id==="floor"?void openFloorMaps():selectSection(id)}
     className={"flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold transition-colors "+
      (section===id?"bg-blue-600 text-white border-blue-600":"hover:bg-muted")}>
     <Icon size={16}/>{title}
    </button>)}
  </div>
  {show&&<div className="rounded-xl border p-4">
   <h3 className="text-lg font-semibold">{show.showName}</h3>
   <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
    <p><strong>Event ID:</strong> {show.eventId||"Not provided"}</p>
    <p><strong>Dates:</strong> {show.startDate??show.showDate}{(show.startDate??show.showDate)!==show.showDate?" – "+show.showDate:""}</p>
    <div className="flex items-start gap-1">
     <p><strong>CGC rooms:</strong> {show.rooms}</p>
     <ShowPilotWhy label="saved CGC rooms">
      <p>This shows the existing Events catalog room list. It can come from an Event Schedule import, your reviewed ZIP, or a manual correction; the catalog does not preserve an original source for every room.</p>
      {show.rooms.split(",").map(room=>room.trim()).filter(Boolean).map(room=>{
       const matched=(zipSchedule?.detected?.evidence??[]).filter(x=>x.field==="room"&&x.value===room);
       const scheduled=scheduleRooms.filter(x=>x.room===room);
       return <div key={room} className="border-t pt-1">
        <strong>{room}</strong>
        {scheduled.slice(0,8).map((item,i)=>
         <p key={"schedule-"+i}><strong>Event Schedule ({item.date}):</strong> Event #{item.eventId} · Space: {item.space} · {item.functionName}</p>)}
        {matched.length?matched.slice(0,4).map((item,i)=>
         <p key={i}><strong>{item.confidence==="assigned"?"Direct ZIP room assignment":item.confidence==="mentioned"?"Unconfirmed mention":"Legacy ZIP evidence"}:</strong> {item.source}{item.context?" — "+item.context:" (exact text not retained)"}</p>
        ):!scheduled.length?<p>No room-specific ZIP or matching saved Event Schedule source was found. To verify, open <strong>Event documents → EOC quick reference → Room assignment check</strong>.</p>:null}
       </div>;
      })}
     </ShowPilotWhy>
    </div>
   </div>
  </div>}
  <div hidden={section!=="overview"}>
   {show?.eventId&&<div className="mb-4"><ShowPilotInstallList key={show.eventId+":"+filesRevision} eventId={show.eventId} showName={show.showName}/></div>}
   {show&&bridge?<div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-2">
     <div className="space-y-2 rounded-xl border p-4">
      <div className="flex items-center gap-2"><BookOpen size={17}/><h3 className="font-semibold">Pre-Con preparation</h3></div>
      {precon?preFields.filter(([key])=>precon[key].trim()).map(([key,label])=>
       <div key={key} className="text-sm"><strong>{label}</strong><p className="whitespace-pre-wrap break-words text-muted-foreground">{precon[key]}</p></div>)
       :<p className="text-sm text-muted-foreground">No saved Pre-Con notes for this show. Open the Pre-Con Notes section above.</p>}
     </div>
     <div className="space-y-2 rounded-xl border p-4">
      <div className="flex items-center gap-2"><BookOpen size={17}/><h3 className="font-semibold">Post-Con outcomes</h3></div>
      {postcon?postFields.filter(([key])=>postcon[key]?.trim()).map(([key,label])=>
       <div key={key} className="text-sm"><strong>{label}</strong><p className="whitespace-pre-wrap break-words text-muted-foreground">{postcon[key]}</p></div>)
       :<p className="text-sm text-muted-foreground">No saved Post-Con report. Open the Post-Con Reports section above.</p>}
     </div>
    </div>
    <div className="space-y-3 rounded-xl border p-4">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Schedule evidence from event ZIP</h3>
      <Button size="sm" variant="outline" onClick={()=>window.dispatchEvent(new CustomEvent("showpilot:navigate",{detail:{tab:"events"}}))}>
       Open Event Schedule for review
      </Button>
     </div>
     {zipSchedule?<div className="space-y-2 text-sm">
      <p className="text-muted-foreground">Source: {zipSchedule.sourceZip} · Imported {zipSchedule.created.slice(0,10)}</p>
      <p><strong>Reviewed show details:</strong> {zipSchedule.reviewed.showName} · {zipSchedule.reviewed.startDate||"Unknown"} to {zipSchedule.reviewed.showDate||"Unknown"}</p>
      <p><strong>Reviewed locations:</strong> {zipSchedule.reviewed.rooms.join(", ")||"Not established"}</p>
      <p className="font-semibold">Engineering, stage, utility and move-in notes to compare:</p>
      {zipSchedule.hints.length?zipSchedule.hints.slice(0,15).map((hint,i)=>
       <p key={i} className="rounded border p-2 text-xs">
        <strong>{hint.topic}:</strong> {hint.text}<span className="mt-1 block text-muted-foreground">Source: {hint.source}</span>
       </p>):<p className="text-xs text-muted-foreground">No actionable scheduling phrases were found in scanned document text.</p>}
      {zipSchedule.detected.warnings.map((w,i)=><p key={i} className="text-xs text-amber-600">Review: {w}</p>)}
      <p className="text-xs text-muted-foreground">Compare these source-backed suggestions with your approved engineering schedule. ZIP imports do not overwrite shifts, workbook formulas or manual edits.</p>
     </div>:<p className="text-sm text-muted-foreground">No saved ZIP schedule review for this show yet. Import an event ZIP to collect show changes, room information and engineering notes.</p>}
    </div>
    <div className="space-y-3 rounded-xl border p-4">
     <h3 className="font-semibold">General event notes</h3>
     <textarea className="min-h-36 w-full rounded border bg-background p-3 text-sm" maxLength={15000}
      value={noteText} onChange={e=>{setNoteText(e.target.value);setNotesDirty(true)}}
      placeholder="Special instructions, client changes, outstanding questions, contacts and other details…"/>
     <div className="flex items-center gap-3">
      <Button size="sm" disabled={!noteText.trim()||saving} onClick={()=>void saveNote()}><Save size={15}/>{saving?"Saving…":"Save notes"}</Button>
      {notesDirty&&<span className="text-xs text-amber-600">Unsaved changes</span>}
     </div>
    </div>
   </div>:<div className="rounded-xl border p-4 text-sm text-muted-foreground">
    {bridge?"Choose a show above, or import a ZIP to create one, to see its event notes.":"Saving show notes requires the ShowPilot portable desktop app."}
   </div>}
  </div>
  {section==="documents"&&<div className="space-y-3">
   {show&&bridge?<ShowPilotEventDocuments key={show.key+":"+filesRevision} show={show} zipSchedule={zipSchedule} scheduleRooms={scheduleRooms} onOpenStage={()=>selectSection("stage")} onOpenFloorMaps={()=>void openFloorMaps()}/>
    :<div className="rounded-xl border p-4 text-sm text-muted-foreground">Choose a show or import Exhibitor Orders / an event ZIP to see its orders, EOCs and diagrams.</div>}
  </div>}
  <div hidden={section!=="precon"}>{visited.includes("precon")&&<PreConPanel focusShow={show}/>}</div>
  <div hidden={section!=="postcon"}>{visited.includes("postcon")&&<PostConPanel focusShow={show}/>}</div>
  <div hidden={section!=="stage"}>{visited.includes("stage")&&
    (show?stagePlanner?.(show):<p className="rounded-xl border p-4 text-sm text-muted-foreground">
      Choose a saved CGC event above before building its stage. Each Event ID has its own stage layout.
    </p>)}</div>
  <div hidden={section!=="floor"}>{visited.includes("floor")&&floorMaps?.(floorFiles,show?.eventId??"")}</div>
  {message&&<p role="status" className="rounded border p-2 text-xs">{message}</p>}
 </section>;
}

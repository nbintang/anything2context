import { useState } from "react";
import { Archive, BookOpen, Boxes, ChevronRight, Ellipsis, FileText, Folder, FolderOpen, FolderPlus, Globe2, Layers3, LayoutDashboard, ListChecks, Moon, PanelLeftClose, Pencil, Plug, Plus, RefreshCw, Search, Settings2, Sun, Trash2, Upload } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

export interface ProjectRecord { id:string; name:string; path:string; available:boolean }
export type ProjectAction = "rename" | "relocate" | "remove";
export const pageNames:Record<string,string> = {overview:"Overview",context:"Context",skills:"Skills",rules:"Rules",integrations:"Integrations",settings:"Settings",templates:"Templates",export:"Export"};
const projectLinks = [["overview","Overview",LayoutDashboard],["context","Context",FileText],["skills","Skills",Boxes],["rules","Rules",ListChecks],["integrations","Integrations",Plug],["settings","Settings",Settings2]] as const;
const generalLinks = [["overview","Overview",LayoutDashboard],["context","Global Context",Globe2],["skills","Skills Library",Boxes],["templates","Templates",BookOpen]] as const;
const systemLinks = [["integrations","Agent Integrations",Plug],["settings","Settings",Settings2]] as const;
export function WorkspaceNav(props:{
 projects:ProjectRecord[]; loading:boolean; error:string; retry:()=>void; projectId:string; page:string; expanded:string[];
 dark:boolean; setDark:(value:boolean)=>void; navigate:(id:string,page:string)=>void; toggle:(id:string)=>void;
 add:()=>void; action:(project:ProjectRecord,action:ProjectAction)=>void; refresh:(project:ProjectRecord)=>void; close?:()=>void;
}) {
 const [search,setSearch] = useState("");
 const {projectId,page,projects} = props;
 const showSearch = projects.length >= 6;
 function navLinks(links:readonly (readonly [string,string,typeof Folder])[], id:string) {
   return links.map(([key,label,Icon])=><button type="button" key={key} className="ws-navlink" aria-current={id===projectId && page===key ? "page":undefined} onClick={()=>props.navigate(id,key)}><Icon aria-hidden="true"/>{label}</button>);
 }
 return <aside className="ws-side">
  <div className="ws-brand"><span className="ws-mark"><Layers3 size={23} strokeWidth={2.15}/></span><strong>Contextant</strong>{props.close && <button className="ws-icon ml-auto" aria-label="Close navigation" onClick={props.close}><PanelLeftClose/></button>}</div>
  <nav aria-label="Workspace navigation" className="ws-nav">
    <section className="ws-general"><h2>General</h2>{navLinks(generalLinks,"")}</section>
    <section className="ws-projects"><div className="ws-labelrow"><h2>Projects</h2><button className="ws-icon" aria-label="Add a project" onClick={props.add}><Plus/></button></div>
    {showSearch && <label className="ws-search"><Search size={14}/><input aria-label="Search projects" placeholder="Search projects" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
    {props.error && <div role="alert" className="ws-message">{props.error} <button onClick={props.retry}>Retry</button></div>}
    {props.loading && <p className="ws-message" role="status">Loading projects…</p>}
    {!props.error && !props.loading && !projects.length && <p className="ws-message">No projects registered</p>}
    {projects.filter(project=>!showSearch || (project.name+" "+project.path).toLowerCase().includes(search.toLowerCase())).map(project=>{
     const open=props.expanded.includes(project.id);
     return <div className="ws-project" key={project.id}>
      <div className="ws-projectrow" data-selected={projectId===project.id}><button type="button" aria-label={project.name} aria-expanded={open} className="ws-projectname" title={project.path} onClick={()=>props.toggle(project.id)}>
      <ChevronRight className={open?"ws-chevron ws-open":"ws-chevron"}/>{open?<FolderOpen/>:<Folder/>}<span><b>{project.name}</b><small>{project.available ? project.path : "Directory unavailable"}</small></span></button>
      <DropdownMenu><DropdownMenuTrigger className="ws-icon" aria-label={"Actions for "+project.name}><Ellipsis/></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <DropdownMenuItem onClick={()=>props.navigate(project.id,"overview")}><FolderOpen/>Open project</DropdownMenuItem>
        <DropdownMenuItem onClick={()=>props.action(project,"rename")}><Pencil/>Rename project</DropdownMenuItem>
        <DropdownMenuItem onClick={()=>props.navigate(project.id,"settings")}><Settings2/>Edit settings</DropdownMenuItem>
        <DropdownMenuItem onClick={()=>props.refresh(project)}><RefreshCw/>Refresh context</DropdownMenuItem>
        <DropdownMenuItem onClick={()=>props.action(project,"relocate")}><Archive/>Change location</DropdownMenuItem>
        <DropdownMenuItem onClick={()=>props.navigate(project.id,"export")}><Upload/>Export context</DropdownMenuItem>
        <DropdownMenuSeparator/><DropdownMenuItem variant="destructive" onClick={()=>props.action(project,"remove")}><Trash2/>Remove project</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu></div>
      {open && <div role="group" aria-label={project.name+" navigation"} className="ws-subnav">{navLinks(projectLinks,project.id)}</div>}
     </div>;
    })}
    {showSearch && search && !projects.some(p=>(p.name+" "+p.path).toLowerCase().includes(search.toLowerCase())) && <p className="ws-message">No matching projects</p>}
    <button className="ws-add" onClick={props.add}><FolderPlus/>Add Project</button>
    </section>
    <section className="ws-system">{navLinks(systemLinks,"")}</section>
  </nav>
  <div className="ws-theme"><span>Appearance</span><div>{([["Light theme",false,Sun],["Dark theme",true,Moon]] as const).map(([label,dark,Icon])=><button key={label} className="ws-icon" title={label} aria-label={label} aria-pressed={props.dark===dark} onClick={()=>props.setDark(dark)}><Icon/></button>)}</div></div>
 </aside>
}

import { contextDirectory, legacyContextDirectory, localEntryExists, projectContextHome } from "./context-home.js";
import { mkdir, lstat, readFile, writeFile, unlink, copyFile, constants, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join, isAbsolute, resolve, relative, sep, parse } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { parseYaml, serializeYaml, object, parseConfiguration, scanSecrets } from "@anything2context/core";
import { safePath, exists, initialize, discoverProject } from "./workspace.js";
import { canonicalLocalPath, writeFileAtomic } from "./files.js";
import { ContextStoreError } from "./context-store.js";

export interface ProjectRecord { id: string; name: string; path: string }
export interface ProjectRegistration { path: string; name: string; initialize?: boolean; inheritGlobal?: boolean; template?: string }
export const importedProjectsPath = (home: string) => join(home, "imported-projects");

const builtin = new Map([
 ["project-brief.md","# Project brief\n\n## Purpose\n\n## Users\n\n## Build and test\n"],
 ["architecture.md","# Architecture\n\n## Components\n\n## Data flow\n\n## Constraints\n"],
 ["conventions.md","# Conventions\n\n## Technology stack\n\n## Coding conventions\n\n## Prohibited practices\n\n## Commands\n"],
]);
const key = (path:string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
function invalid(message:string): never { throw new ContextStoreError(400, message); }
function validateName(value:unknown) { if (typeof value !== "string" || !value.trim() || value.trim().length > 120 || /[\u0000-\u001f]/u.test(value)) invalid("Enter a project name between 1 and 120 characters."); return value.trim(); }
export async function readProjectRegistry(home:string) {
 const path = await safePath(home, join(home,"projects.yaml"));
 if (!await exists(path)) return {version:2, projects:[] as ProjectRecord[]};
 const data=object(parseYaml(await readFile(path,"utf8")));
 if ((data.schema_version !== 1 && data.schema_version !== 2) || !Array.isArray(data.projects)) invalid("Invalid projects.yaml. Restore a valid project registry.");
 const registryHome = await canonicalLocalPath(home);
 const legacyImports = importedProjectsPath(join(dirname(registryHome), legacyContextDirectory));
 function relocated(path: string) {
   const candidate = join(importedProjectsPath(registryHome), basename(path));
   return basename(registryHome) === contextDirectory && key(dirname(path)) === key(legacyImports) && localEntryExists(candidate) ? candidate : path;
 }
 async function registeredPath(path: string) {
   const canonical = process.platform === "win32" ? await canonicalLocalPath(path).catch(() => resolve(path)) : resolve(path);
   return relocated(canonical);
 }
 const projects:ProjectRecord[]=await Promise.all(data.projects.map(async (raw:unknown)=>{
   if(data.schema_version === 1 && typeof raw==="string" && isAbsolute(raw)) return {id:createHash("sha256").update(key(raw)).digest("hex").slice(0,32),name:basename(raw),path:await registeredPath(raw)};
   const row=object(raw);
   if(data.schema_version!==2 || typeof row.id!=="string" || !/^[\w-]+$/.test(row.id) || typeof row.path!=="string" || !isAbsolute(row.path)) invalid("Invalid project record.");
   return {id:row.id,name:validateName(row.name),path:await registeredPath(row.path)};
 }));
 if(new Set(projects.map(p=>key(p.path))).size!==projects.length || new Set(projects.map(p=>p.id)).size!==projects.length) invalid("Duplicate project registry entries.");
 return {version:data.schema_version, projects};
}

export async function withProjectRegistryLock<T>(home:string, run:()=>Promise<T>, recoverInterrupted = false) {
 await safePath(home); await mkdir(home,{recursive:true});
 const path=await safePath(home,join(home,"projects.yaml")), lock=await safePath(home,path+".lock");
 for(let attempt=0;;attempt++) {
   try {await writeFile(lock,JSON.stringify({pid:process.pid}),{flag:"wx",mode:0o600});break;}
   catch(error){
     if(!(error instanceof Error && "code" in error && error.code==="EEXIST")) throw error;
     if (recoverInterrupted) {
       const original = await readFile(await safePath(home, lock), "utf8").catch(() => "");
       const owner = /^\{"pid":([1-9]\d{0,9})\}$/.exec(original);
       if (owner) {
         let exited = false;
         try { process.kill(Number(owner[1]), 0); }
         catch (failure) { exited = failure instanceof Error && "code" in failure && failure.code === "ESRCH"; }
         if (exited) {
           const recovery = await safePath(home, lock + ".recover");
           await writeFile(recovery, "", { flag: "wx", mode: 0o600 });
           try {
             if (await readFile(await safePath(home, lock), "utf8") !== original)
               invalid("Project registry lock changed. Try recovery again.");
             const result = await run();
             await unlink(lock);
             return result;
           } finally { await unlink(recovery); }
         }
       }
     }
     if(attempt>=80) invalid("Project registry is busy. Retry once the other operation finishes.");
     await delay(25);
   }
 }
 try { return await run(); }
 finally {await unlink(lock);}
}
async function editRegistry<T>(home:string, change:(rows:ProjectRecord[])=>Promise<T>) {
 return withProjectRegistryLock(home, async () => {
   const path=await safePath(home,join(home,"projects.yaml"));
   const {version,projects}=await readProjectRegistry(home);
   const before=JSON.stringify(projects);
   const result=await change(projects);
   if(version!==2 || before!==JSON.stringify(projects)){
     if(version===1 && await exists(path)) {
       const backup=await safePath(home,path+".v1.bak");
       try {await copyFile(path,backup,constants.COPYFILE_EXCL);} catch(error){if(!(error instanceof Error && "code" in error && error.code==="EEXIST"))throw error;}
     }
     await writeFileAtomic(path,serializeYaml({schema_version:2,projects}),0o600);
   }
   return result;
 });
}
export async function registeredProjects(home:string) {return (await readProjectRegistry(home)).projects.map(p=>p.path);}
async function projectAvailable(home: string, path: string) {
  const project = await discoverProject(path, home).catch(() => undefined);
  return project !== undefined && key(project) === key(path);
}
export async function projectRecords(home:string) {
 const {projects}=await readProjectRegistry(home);
 return Promise.all(projects.map(async row=>({...row, available: await projectAvailable(home, row.path)})));
}
export async function findRegisteredProject(home: string, selection: { id?: string; path?: string }) {
  const { id, path } = selection;
  const canonical = path && isAbsolute(path)
    ? await canonicalLocalPath(path).catch(() => undefined)
    : undefined;
  if ((path && !canonical) || (!id && !canonical)) return undefined;
  const record = (await readProjectRegistry(home)).projects.find((row) =>
    (!id || row.id === id) && (!canonical || key(row.path) === key(canonical)),
  );
  if (record) return { ...record, available: await projectAvailable(home, record.path) };
}
export async function listProjectTemplates(home:string) {
 const root=await safePath(home,join(home,"templates"));
 const entries=await exists(root) ? await readdir(root,{withFileTypes:true}) : [];
 return [...new Set([...builtin.keys(),...entries.filter(e=>e.isFile() && /^[\w .-]+\.md$/i.test(e.name)).map(e=>e.name)])].sort();
}
export async function readProjectTemplate(home:string,name:string) {
 if(!(await listProjectTemplates(home)).includes(name)) invalid("Choose an available context template.");
 const path=await safePath(home,join(home,"templates",name));
 if(!await exists(path)) return builtin.get(name)!;
 if((await lstat(path)).size>512*1024) invalid("Template exceeds 512 KiB.");
 return readFile(path,"utf8");
}
export async function projectRoot(home:string,input:string){
 if(typeof input!=="string" || !isAbsolute(input) || !input.trim()) invalid("Enter the absolute path of an existing local directory.");
 if(process.platform==="win32" && !/^[a-z]:[\\/]/i.test(input)) invalid("Choose a local drive directory.");
 const selected=await safePath(resolve(input));
 if(!await exists(selected) || !(await lstat(selected)).isDirectory()) invalid("Directory does not exist. Choose an existing local directory.");
 const root=await realpath(selected);
 const registryHome = await canonicalLocalPath(home);
 const rel=relative(registryHome,root);
 const managedImport = key(dirname(root)) === key(importedProjectsPath(registryHome));
 if(root===parse(root).root || rel==="" || (!managedImport && !isAbsolute(rel) && rel!==".." && !rel.startsWith(".."+sep)) || key(projectContextHome(root))===key(registryHome)) invalid("Select a project directory outside Anything2Context's global data folder.");
 return root;
}
export async function inspectProject(home:string,input:string) {
 const path=await projectRoot(home,input);
 const folder=await safePath(path,projectContextHome(path));
 const initialized=await exists(folder);
 if(initialized && await discoverProject(path,home)!==path) invalid("This directory contains a global or invalid .a2c folder.");
 const configPath=await safePath(path,join(folder,"config.yaml"));
 const config=parseConfiguration(await exists(configPath)?await readFile(configPath,"utf8"):undefined);
 return {path,initialized,registered:(await registeredProjects(home)).some(v=>key(v)===key(path)),templates:await listProjectTemplates(home),inheritGlobal:config.inherit_global};
}
export async function addProject(home:string,options:ProjectRegistration, idempotent=false){
 const name=validateName(options.name);
 const inspected=await inspectProject(home,options.path);
 if(!inspected.initialized && !options.initialize) invalid("Initialize Anything2Context in this directory to register it.");
 const body=!inspected.initialized && options.template ? await readProjectTemplate(home,options.template):undefined;
 if(body && scanSecrets(body).length) invalid("The template contains a possible secret. Review it before initializing a shared project.");
 await initialize(home,"global");
 return editRegistry(home,async rows=>{
   const duplicate=rows.find(row=>key(row.path)===key(inspected.path));
   if(duplicate){if(!idempotent)invalid("This project is already registered.");return {...duplicate,available:true};}
   const folder=projectContextHome(inspected.path);
   if(!inspected.initialized){ if(await exists(folder))invalid("Project changed. Inspect the directory again."); await initialize(folder,"project",{inheritGlobal:options.inheritGlobal,body});}
   else if(await discoverProject(inspected.path,home)!==inspected.path) invalid("Project moved. Inspect the directory again.");
   const project={id:randomUUID(),name,path:inspected.path}; rows.push(project); return {...project,available:true};
 });
}
export async function registerProject(home:string,project:string){
 const root=resolve(project);
 return (await addProject(home,{path:root,name:basename(root)},true)).path;
}
export async function updateProject(home:string,id:string,changes:{name?:string;path?:string}){
 const path=changes.path===undefined?undefined:await projectRoot(home,changes.path);
 if(path && await discoverProject(path,home)!==path) invalid("Choose the relocated directory containing this project's .a2c folder.");
 return editRegistry(home,async rows=>{
   const row=rows.find(row=>row.id===id);
   if(!row)throw new ContextStoreError(404,"Project is no longer registered.");
   if(path && rows.some(other=>other.id!==id && key(other.path)===key(path))) invalid("Location already belongs to another project.");
   if(changes.name!==undefined)row.name=validateName(changes.name);
   if(path)row.path=path;
   return {...row,available:await discoverProject(row.path,home)===row.path};
 });
}
export async function unregisterProject(home:string,id:string){
 return editRegistry(home,async rows=>{
   const index=rows.findIndex(row=>row.id===id);
   if(index<0)throw new ContextStoreError(404,"Project is no longer registered.");
   rows.splice(index,1);
 });
}

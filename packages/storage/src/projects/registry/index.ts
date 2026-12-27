export { withProjectRegistryLock } from "@/projects/registry/lock";
export {
  addProject,
  findRegisteredProject,
  importedProjectsPath,
  inspectProject,
  projectRecords,
  projectRoot,
  readProjectRegistry,
  registeredProjects,
  registerProject,
  unregisterProject,
  updateProject,
  type ProjectRecord,
  type ProjectRegistration,
} from "@/projects/registry/store";
export {
  listProjectTemplates,
  readProjectTemplate,
} from "@/projects/registry/templates";

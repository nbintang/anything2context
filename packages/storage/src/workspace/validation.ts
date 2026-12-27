import { loadWorkspace } from "@/workspace/loader";
import { scanSecrets, serializeYaml } from "@anything2context/core";

export function validateWorkspace(
  workspace: Awaited<ReturnType<typeof loadWorkspace>>,
) {
  for (const layer of workspace.layers)
    for (const entry of layer.entries) {
      if (
        scanSecrets(
          serializeYaml(entry.document.frontmatter) + entry.document.body,
        ).length
      )
        throw new Error(`Secret terdeteksi: ${entry.source}`);
    }
  if (
    workspace.resolution.diagnostics.some(
      (d) => d.kind === "conflict" || d.message === "Repeated instruction",
    )
  )
    throw new Error("Context conflict: inspect a2c resolve");
}

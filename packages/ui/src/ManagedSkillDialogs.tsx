import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { DestinationFolderSelect } from "./DestinationFolderSelect";
import { resourceDestinations, resourcePathKey } from "./resource-actions";
import { resourceParent } from "./skill-resource-path";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { contextRequest } from "./context-api";
import { json, managedApi } from "./workspace";
import type { SkillResourceAction } from "./SkillExplorer";

export type ManagedOperation =
  | "rename"
  | "duplicate"
  | "trash"
  | "restore"
  | "file"
  | "folder"
  | "move"
  | "remove"
  | "copy";

const labels: Record<ManagedOperation, string> = {
  rename: "Rename Skill",
  duplicate: "Duplicate Skill",
  trash: "Move to Trash",
  restore: "Restore Skill",
  file: "New File",
  folder: "New Folder",
  move: "Rename Resource",
  remove: "Remove Resource",
  copy: "Duplicate",
};

function copyName(path: string, existing: ReadonlySet<string>) {
  const folder = resourceParent(path);
  const leaf = path.slice(folder ? folder.length + 1 : 0);
  const dot = leaf.lastIndexOf(".");
  const stem = dot > 0 ? leaf.slice(0, dot) : leaf;
  const extension = dot > 0 ? leaf.slice(dot) : "";
  const prefix = (folder ? folder + "/" : "") + stem + "-copy";
  let name = prefix + extension;
  for (let i = 2; existing.has(resourcePathKey(name)); i++) name = prefix + "-" + i + extension;
  return name;
}

export function ManagedActionDialog({
  operation,
  packages,
  resource,
  projectResourceUrl,
  packageFiles = [],
  packageFolders = [],
  close,
  done,
}: {
  operation: ManagedOperation;
  packages: { name: string; label?: string }[];
  resource?: SkillResourceAction;
  projectResourceUrl?: string;
  packageFiles?: string[];
  packageFolders?: string[];
  close: () => void;
  done: (name?: string, backup?: string) => void;
}) {
  const actionUrl = projectResourceUrl ?? managedApi("/action");
  const item = resource && "from" in resource ? resource : undefined;
  const from = item?.from;
  const destination = item?.destination;
  const parent = resource && "parent" in resource ? resource.parent : "";
  const label = item && operation !== "copy"
    ? operation === "remove" ? "Move to Trash"
      : `${destination ? "Rename" : "Move"} ${item.folder ? "Folder" : "File"}`
    : labels[operation];
  const chooseFolder = operation === "move" && from !== undefined && destination === undefined;
  const leaf = from?.split("/").at(-1) ?? "";
  const existing = new Set([...packageFiles, ...packageFolders].map(resourcePathKey));
  const destinations = chooseFolder ? resourceDestinations(from, packageFolders, packageFiles) : [];
  const [to, setTo] = useState(
    operation === "move"
      ? destination ?? (destinations[0] ? destinations[0] + "/" + leaf : leaf)
      : operation === "duplicate"
        ? packages[0]?.name.slice(0, 59).replace(/-$/, "") + "-copy"
        : operation === "copy" && from
          ? copyName(from, existing)
          : "",
  );
  const [review, setReview] =
    useState<{ name: string; token: string; affected: string[] }[]>();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState(false);
  const needsPath = ["file", "folder", "move", "rename", "duplicate", "copy"].includes(
    operation,
  );
  const destructive = operation === "trash" || operation === "remove";
  const creating = operation === "file" || operation === "folder";
  const target = creating && parent ? parent + "/" + to : to;
  const invalid = (creating && /[/\\]/.test(to)) || (chooseFolder && !destinations.length);
  async function submit() {
    if (invalid) return;
    setBusy(true);
    const failures: string[] = [];
    let name: string | undefined;
    let backup: string | undefined;
    if (review) {
      for (const plan of review) {
        try {
          const response = await contextRequest<{ name?: string; destination?: string; backup?: string }>(
            actionUrl,
            json("PUT", {
              name: plan.name,
              operation,
              from,
              to: target,
              token: plan.token,
            }),
          );
          name = resource
            ? operation === "remove" ? undefined : response.destination ?? target
            : response.name;
          backup = response.backup;
        } catch (error) {
          failures.push(plan.name + " · " + (error as Error).message);
        }
      }
      if (!failures.length && !errors.length) done(name, backup);
      else {
        setErrors([...errors, ...failures]);
        setResult(true);
      }
    } else {
      const plans = [];
      for (const item of packages) {
        try {
          const response = await contextRequest<{
            token: string;
            affected?: string[];
          }>(
            actionUrl,
            json("POST", { name: item.name, operation, from, to: target }),
          );
          plans.push({
            name: item.name,
            token: response.token,
            affected: response.affected ?? [],
          });
        } catch (error) {
          failures.push(
            (item.label ?? item.name) + " · " + (error as Error).message,
          );
        }
      }
      if (plans.length) setReview(plans);
      setErrors(failures);
    }
    setBusy(false);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          if (result && !projectResourceUrl) done();
          else close();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription className="break-all">
            {from ?? (parent || packages.map((item) => item.label ?? item.name).join(", "))}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {chooseFolder && (
            <DestinationFolderSelect
              folders={destinations}
              rootLabel="Package root"
              value={resourceParent(to)}
              disabled={busy || !!review}
              onChange={(folder) => setTo(folder ? folder + "/" + leaf : leaf)}
            />
          )}
          {needsPath && !chooseFolder && (
            <Field data-invalid={!!errors.length}>
              <FieldLabel htmlFor="managed-destination">
                {operation === "rename" || operation === "duplicate"
                  ? "Skill name"
                  : creating ? "Name" : "Package-relative path"}
              </FieldLabel>
              <Input
                id="managed-destination"
                value={to}
                required
                readOnly={destination !== undefined}
                aria-invalid={!!errors.length}
                aria-describedby={errors.length ? "managed-action-errors" : undefined}
                disabled={busy || !!review}
                onChange={(event) => setTo(event.target.value)}
              />
              {creating && invalid && <p className="text-xs text-destructive">Enter a name without folder separators.</p>}
            </Field>
          )}
          {review && !result && (
            <ul className="max-h-56 overflow-auto rounded-md border p-3 text-sm">
              {review.map((plan) => (
                <li key={plan.name} className="break-all">
                  <strong>
                    {packages.find((item) => item.name === plan.name)?.label ??
                      plan.name}
                  </strong>
                  {plan.affected.map((file) => (
                    <div className="font-mono text-xs" key={file}>
                      {file}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {!!errors.length && (
            <Alert id="managed-action-errors" variant="destructive">
              <AlertDescription>
                {errors.map((error) => (
                  <div key={error}>{error}</div>
                ))}
              </AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            {result ? (
              <Button type="button" onClick={() => projectResourceUrl ? close() : done()}>
                Close
              </Button>
            ) : (
              <Button
                type="submit"
                variant={review && destructive ? "destructive" : "default"}
                disabled={busy || invalid}
              >
                {busy
                  ? "Working…"
                  : review
                    ? label
                    : "Review Changes"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ManagedDetailsDialog({
  skill,
  close,
  done,
}: {
  skill?: { name: string; category?: string; tags?: string[] };
  close: () => void;
  done: () => void;
}) {
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(skill?.category ?? "");
  const [tags, setTags] = useState(skill?.tags?.join(", ") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const organization = { category, tags: tags.split(",") };
      await contextRequest(
        managedApi(skill ? "/organization" : ""),
        json(skill ? "PUT" : "POST", { name, description, organization }),
      );
      done();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{skill ? "Organize Skill" : "New Skill"}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <FieldGroup>
            {!skill && (
              <>
                <Field>
                  <FieldLabel htmlFor="managed-name">Skill name</FieldLabel>
                  <Input
                    id="managed-name"
                    required
                    maxLength={64}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="managed-description">
                    Description
                  </FieldLabel>
                  <Textarea
                    id="managed-description"
                    required
                    maxLength={4096}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="managed-category">Category</FieldLabel>
              <Input
                id="managed-category"
                maxLength={80}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="managed-tags">
                Tags (comma separated)
              </FieldLabel>
              <Input
                id="managed-tags"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
              />
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : skill ? "Save" : "Create Skill"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { contextRequest } from "./context-api";
import { json, managedApi } from "./workspace";

export type ManagedOperation =
  | "rename"
  | "duplicate"
  | "trash"
  | "restore"
  | "file"
  | "folder"
  | "move"
  | "remove";

const labels: Record<ManagedOperation, string> = {
  rename: "Rename Skill",
  duplicate: "Duplicate Skill",
  trash: "Move to Trash",
  restore: "Restore Skill",
  file: "New File",
  folder: "New Folder",
  move: "Rename Resource",
  remove: "Remove Resource",
};

export function ManagedActionDialog({
  operation,
  packages,
  from,
  close,
  done,
}: {
  operation: ManagedOperation;
  packages: { name: string; label?: string }[];
  from?: string;
  close: () => void;
  done: (name?: string) => void;
}) {
  const [to, setTo] = useState(
    operation === "move"
      ? (from ?? "")
      : operation === "duplicate"
        ? packages[0]?.name + "-copy"
        : "",
  );
  const [review, setReview] =
    useState<{ name: string; token: string; affected: string[] }[]>();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState(false);
  const needsPath = ["file", "folder", "move", "rename", "duplicate"].includes(
    operation,
  );
  const destructive = operation === "trash" || operation === "remove";
  async function submit() {
    setBusy(true);
    const failures: string[] = [];
    let name: string | undefined;
    if (review) {
      for (const plan of review) {
        try {
          const response = await contextRequest<{ name: string }>(
            managedApi("/action"),
            json("PUT", {
              name: plan.name,
              operation,
              from,
              to,
              token: plan.token,
            }),
          );
          name = response.name;
        } catch (error) {
          failures.push(plan.name + " · " + (error as Error).message);
        }
      }
      if (!failures.length && !errors.length) done(name);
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
            managedApi("/action"),
            json("POST", { name: item.name, operation, from, to }),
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
          if (result) done();
          else close();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels[operation]}</DialogTitle>
          <DialogDescription className="break-all">
            {from ?? packages.map((item) => item.label ?? item.name).join(", ")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {needsPath && (
            <Field>
              <FieldLabel htmlFor="managed-destination">
                {operation === "rename" || operation === "duplicate"
                  ? "Skill name"
                  : "Package-relative path"}
              </FieldLabel>
              <Input
                id="managed-destination"
                value={to}
                required
                disabled={busy || !!review}
                onChange={(event) => setTo(event.target.value)}
              />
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
            <Alert variant="destructive">
              <AlertDescription>
                {errors.map((error) => (
                  <div key={error}>{error}</div>
                ))}
              </AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            {result ? (
              <Button type="button" onClick={() => done()}>
                Close
              </Button>
            ) : (
              <Button
                type="submit"
                variant={review && destructive ? "destructive" : "default"}
                disabled={busy}
              >
                {busy
                  ? "Working…"
                  : review
                    ? labels[operation]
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

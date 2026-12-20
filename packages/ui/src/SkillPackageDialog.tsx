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
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { contextRequest } from "./context-api";
import { api, json } from "./workspace";

export function SkillPackageDialog({
  id,
  path,
  operation,
  close,
  saved,
}: {
  id: string;
  path: string;
  operation: "rename" | "trash";
  close: () => void;
  saved: (destination?: string) => void;
}) {
  const [name, setName] = useState("");
  const [plan, setPlan] = useState<{
    token: string;
    files: string[];
    destination?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renaming = operation === "rename";
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const result = await contextRequest<{
        token: string;
        files: string[];
        destination?: string;
      }>(
        api("projects/skill/package", id, { path }),
        json(plan ? "PUT" : "POST", { operation, name, token: plan?.token }),
      );
      if (plan) saved(result.destination);
      else setPlan(result);
    } catch (error) {
      setError((error as Error).message);
      setPlan(undefined);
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
          <DialogTitle>
            {renaming ? "Rename Skill" : "Move Skill Package to Trash"}
          </DialogTitle>
          <DialogDescription className="break-all">{path}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {renaming && (
            <Field>
              <FieldLabel htmlFor="renamed-skill">New skill name</FieldLabel>
              <Input
                id="renamed-skill"
                required
                maxLength={64}
                disabled={busy}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setPlan(undefined);
                }}
              />
            </Field>
          )}
          {plan && (
            <div className="flex min-w-0 flex-col gap-2 text-sm">
              {plan.destination ? (
                <p className="break-all">
                  The folder and SKILL.md name will change to{" "}
                  <code>{plan.destination}</code>. No activation or selection
                  entries need updating.
                </p>
              ) : (
                <p>
                  The entire package will move to local trash, including these
                  files.
                </p>
              )}
              <ul className="max-h-[40vh] overflow-auto rounded-lg border p-2 font-mono text-xs">
                {plan.files.map((file) => (
                  <li className="break-all" key={file}>
                    {file}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="submit"
              variant={plan && !renaming ? "destructive" : "default"}
              disabled={busy}
            >
              {plan
                ? renaming
                  ? "Confirm Rename"
                  : "Move Package to Trash"
                : "Preview Changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

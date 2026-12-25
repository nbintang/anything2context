import { useState } from "react";
import { skillNamePattern } from "@anything2context/core/skills";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { contextRequest } from "./context-api";
import { api, json } from "./workspace";

export function SkillCopyDialog({
  id,
  path,
  name,
  duplicate,
  close,
  saved,
}: {
  id: string;
  path: string;
  name: string;
  duplicate: boolean;
  close: () => void;
  saved: (path: string) => void;
}) {
  const [destination, setDestination] = useState(
    duplicate ? name.slice(0, 59).replace(/-$/, "") + "-copy" : name,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
            {duplicate ? "Duplicate Skill" : "Copy & Edit"}
          </DialogTitle>
          <DialogDescription>
            Copy the complete package and its resources to .agents/skills/.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !skillNamePattern.test(destination)) return;
            setBusy(true);
            setError("");
            try {
              const result = await contextRequest<{ path: string }>(
                api("projects/skill/copy", id, { path }),
                json("POST", { name: destination }),
              );
              saved(result.path);
            } catch (error) {
              setError((error as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor="copy-skill-name">Destination name</FieldLabel>
            <Input
              id="copy-skill-name"
              maxLength={64}
              required
              value={destination}
              disabled={busy}
              aria-invalid={!!error}
              aria-describedby={error ? "copy-skill-error" : undefined}
              onChange={(event) => setDestination(event.target.value)}
            />
            {error && <FieldError id="copy-skill-error">{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="submit"
              disabled={busy || !skillNamePattern.test(destination)}
            >
              Copy Skill
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

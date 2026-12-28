import { useState } from "react";
import { renderDiff } from "@anything2context/core/diff";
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
import { contextRequest } from "@/context-api";
import { json } from "@/workspace";

export interface SkillActivationReview {
  before: string;
  after: string;
  token: string;
}

export function SkillActivationDialog({
  url,
  enabled,
  review,
  close,
  saved,
}: {
  url: string;
  enabled: boolean;
  review: SkillActivationReview;
  close: () => void;
  saved: (active: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function apply() {
    setBusy(true);
    setError("");
    try {
      const { active } = await contextRequest<{ active: boolean }>(url, {
        ...json("PUT", { enabled }),
        headers: {
          "Content-Type": "application/json",
          "If-Match": review.token,
        },
      });
      saved(active);
      close();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review skill activation</DialogTitle>
          <DialogDescription>Confirm the changes to project configuration.</DialogDescription>
        </DialogHeader>
        <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border p-3 text-xs">
          {renderDiff(review.before, review.after)}
        </pre>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy} onClick={() => void apply()}>Apply Activation</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

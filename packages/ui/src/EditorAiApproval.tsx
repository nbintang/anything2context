import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { buildAiPrompt } from "@/components/extensions/ai/prompt";
import type { AiTransport } from "@/components/extensions/ai/types";
import { contextRequest } from "@/context-api";
import { api } from "@/workspace";

interface Preview {
  token: string;
  endpoint: string;
  payload: {
    model: string;
    messages: { role: string; content: string }[];
  };
}

export function useEditorAiApproval(
  projectId: string,
  path: string,
  revision?: string,
) {
  const [approval, setApproval] = useState<{
    preview: Preview;
    finish: (approved: boolean) => void;
  }>();
  const transport: AiTransport = async (request, { signal }) => {
    if (!revision) throw new Error("Open a saved project document first.");
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json", "If-Match": revision },
    };
    const preview = await contextRequest<Preview>(
      api("ai/editor/preflight", projectId, { path }),
      {
        ...options,
        signal,
        body: JSON.stringify({ prompt: buildAiPrompt(request) }),
      },
    );
    const proposal = api("ai/proposal/" + preview.token, projectId, { path });
    let completed = false;
    try {
      const approved = await new Promise<boolean>((resolve) => {
        signal.throwIfAborted();
        const abort = () => finish(false);
        const finish = (confirmed: boolean) => {
          signal.removeEventListener("abort", abort);
          setApproval((current) =>
            current?.finish === finish ? undefined : current,
          );
          resolve(confirmed);
        };
        signal.addEventListener("abort", abort, { once: true });
        setApproval({ preview, finish });
      });
      if (!approved) throw new Error("Request cancelled.");
      const result = await contextRequest<{ text: string }>(proposal, {
        ...options,
        signal,
      });
      completed = true;
      return result.text;
    } finally {
      // Successful requests consume the token. Cancel any token left after dismissal or failure.
      if (!completed) {
        void fetch(proposal, { ...options, method: "DELETE" }).catch(
          () => undefined,
        );
      }
    }
  };
  const dialog = (
    <AlertDialog
      open={!!approval}
      onOpenChange={(open) => {
        if (!open) approval?.finish(false);
      }}
    >
      <AlertDialogContent className="max-w-[calc(100%-2rem)] sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Review AI request</AlertDialogTitle>
          <AlertDialogDescription className="break-all">
            {approval?.preview.payload.model} · {approval?.preview.endpoint}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div
          className="max-h-[50vh] divide-y overflow-auto rounded-lg border"
          role="region"
          aria-label="Outgoing messages"
          tabIndex={0}
        >
          {approval?.preview.payload.messages.map((message) => (
            <div key={message.role} className="p-3">
              <h3 className="mb-1 text-xs font-medium">
                {message.role === "system"
                  ? "Instructions"
                  : "Prompt and document excerpt"}
              </h3>
              <pre className="whitespace-pre-wrap break-words font-mono text-xs">
                {message.content}
              </pre>
            </div>
          ))}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button onClick={() => approval?.finish(true)}>
            Approve and send
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { transport, dialog };
}

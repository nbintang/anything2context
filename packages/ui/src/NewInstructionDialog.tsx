import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { nativeInstruction } from "@anything2context/core";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { workspaceLink } from "@/routes";

const namedRules = [
  {
    path: ".claude/rules/project.md",
    label: "Claude rule",
    extension: ".md",
  },
  {
    path: ".cursor/rules/project.mdc",
    label: "Cursor rule",
    extension: ".mdc",
  },
  {
    path: ".github/instructions/project.instructions.md",
    label: "Copilot rule",
    extension: ".instructions.md",
  },
];

export function NewInstructionDialog({
  projectId,
  targets,
  existingPaths,
}: {
  projectId: string;
  targets?: string[];
  existingPaths: string[];
}) {
  const navigate = useNavigate();
  const [preset, setPreset] = useState<string | null>(null);
  const [filename, setFilename] = useState("");
  const rule = namedRules.find((option) => option.path === preset);
  const directory = rule?.path.slice(0, rule.path.lastIndexOf("/") + 1) ?? "";
  const name = filename.trim();
  const path = name ? directory + name : "";
  const formats = new Map([
    ...(targets?.map((target) => [target, target] as const) ?? []),
    ...namedRules.map((rule) => [rule.path, rule.label] as const),
  ]);
  const error = existingPaths.includes(path)
    ? "An instruction already uses this path."
    : rule && name && (name.includes("/") || !name.endsWith(rule.extension))
      ? `Enter a file name ending in ${rule.extension}.`
      : path && !nativeInstruction(path, targets)
        ? "Use a supported instruction path or a configured custom path."
        : "";

  function openEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!path || error) return;
    void navigate(
      workspaceLink({
        id: projectId,
        page: "instructions",
        file: path,
        newInstruction: true,
      }),
    );
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          setPreset(null);
          setFilename("");
        }
      }}
    >
      <DialogTrigger render={<Button disabled={!targets} />}>
        <Plus data-icon="inline-start" /> New instruction
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New instruction</DialogTitle>
          <DialogDescription>
            Choose an agent format, then name the file.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={openEditor}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="instruction-format">Format</FieldLabel>
              <Select
                value={preset}
                onValueChange={(value) => {
                  setPreset(value);
                  const rule = namedRules.find(
                    (option) => option.path === value,
                  );
                  setFilename(
                    rule ? rule.path.split("/").at(-1)! : (value ?? ""),
                  );
                }}
              >
                <SelectTrigger
                  id="instruction-format"
                  className="w-full min-w-0"
                >
                  <SelectValue placeholder="Choose a format" />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    {[...formats].map(([value, label]) => (
                      <SelectItem key={value} value={value} label={label}>
                        <span className="min-w-0 whitespace-normal break-all">
                          {label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="instruction-filename">
                {rule ? "File name" : "File path"}
              </FieldLabel>
              <Input
                id="instruction-filename"
                value={filename}
                placeholder="AGENTS.md"
                maxLength={1024}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={Boolean(error)}
                aria-describedby={
                  error
                    ? "instruction-filename-error"
                    : "instruction-filename-hint"
                }
                onChange={(event) => setFilename(event.target.value)}
              />
              {error && (
                <FieldError id="instruction-filename-error">{error}</FieldError>
              )}
              <FieldDescription
                id="instruction-filename-hint"
                className="break-all"
              >
                {rule ? (
                  <>
                    Saves to <code>{path && !error ? path : directory}</code>.
                  </>
                ) : (
                  "Enter a project-relative path. Native files must use the agent’s naming rules."
                )}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={!path || Boolean(error)}>
              Open editor
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

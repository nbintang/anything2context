import { useId, useState } from "react";
import {
  readContextForm,
  type ContextFormValues,
} from "@contextant/core/context-form";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const namedFields = {
  stack: {
    title: "Tech stack",
    labels: ["Runtime", "Bahasa", "Framework", "Package manager"],
  },
  commands: { title: "Perintah", labels: ["Build", "Test", "Lint"] },
} as const;

export function ContextForm({
  body,
  onChange,
}: {
  body: string;
  onChange: (body: string) => void;
}) {
  const [form] = useState(() => readContextForm(body));
  const [values, setValues] = useState(form.values);
  const id = useId();

  function update(section: keyof ContextFormValues, value: string[]) {
    const next = { ...values, [section]: value };
    setValues(next);
    const changes: Partial<ContextFormValues> = {};
    for (const key of Object.keys(next) as (keyof ContextFormValues)[]) {
      if (next[key] !== form.values[key]) changes[key] = next[key];
    }
    onChange(form.apply(changes));
  }

  function named(section: keyof typeof namedFields) {
    const { title, labels } = namedFields[section];
    return (
      <FieldSet className="rounded-xl border bg-card p-4 sm:p-5">
        <FieldLegend>{title}</FieldLegend>
        {form.unsupported.includes(section) ? (
          <FieldDescription>
            Buka Visual atau Markdown untuk mengedit bagian ini.
          </FieldDescription>
        ) : (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            {labels.map((label, index) => {
              const inputId = `${id}-${section}-${index}`;
              return (
                <Field key={label}>
                  <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
                  <Input
                    id={inputId}
                    value={values[section][index] ?? ""}
                    onChange={(event) => {
                      const fields = [...values[section]];
                      fields[index] = event.target.value;
                      update(section, fields);
                    }}
                  />
                </Field>
              );
            })}
          </FieldGroup>
        )}
      </FieldSet>
    );
  }

  return (
    <FieldGroup role="group" aria-label="Form konteks">
      {named("stack")}
      <div className="grid gap-4 sm:grid-cols-2">
        {(["conventions", "restrictions"] as const).map((section) => {
          const label = section === "conventions" ? "Konvensi" : "Larangan";
          const inputId = `${id}-${section}`;
          const unsupported = form.unsupported.includes(section);
          return (
            <FieldSet
              key={section}
              className="rounded-xl border bg-card p-4 sm:p-5"
            >
              {unsupported ? (
                <>
                  <FieldLegend>{label}</FieldLegend>
                  <FieldDescription>
                    Buka Visual atau Markdown untuk mengedit bagian ini.
                  </FieldDescription>
                </>
              ) : (
                <Field>
                  <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
                  <Textarea
                    id={inputId}
                    aria-describedby={`${inputId}-help`}
                    rows={4}
                    value={values[section].join("\n")}
                    onChange={(event) =>
                      update(section, event.target.value.split("\n"))
                    }
                  />
                  <FieldDescription id={`${inputId}-help`}>
                    Satu aturan per baris.
                  </FieldDescription>
                </Field>
              )}
            </FieldSet>
          );
        })}
      </div>
      {named("commands")}
    </FieldGroup>
  );
}

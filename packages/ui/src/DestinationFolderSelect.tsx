import { Field, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useId } from "react";

export function DestinationFolderSelect({
  folders,
  rootLabel,
  value,
  disabled,
  onChange,
}: {
  folders: string[];
  rootLabel: string;
  value: string;
  disabled: boolean;
  onChange: (folder: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>Destination folder</FieldLabel>
      <NativeSelect
        id={id}
        disabled={disabled || !folders.length}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {!folders.length && (
          <NativeSelectOption value="">No available folders</NativeSelectOption>
        )}
        {folders.map((folder) => (
          <NativeSelectOption key={folder} value={folder}>
            {folder || rootLabel}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

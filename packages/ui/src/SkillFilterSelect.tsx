import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

export function SkillFilterSelect({
  label,
  id,
  disabled,
  items,
  value,
  onChange,
  className,
}: {
  label?: string;
  id?: string;
  disabled?: boolean;
  items: { value: string; label: string; badge?: boolean }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const selected = items.find((item) => item.value === value);
  return (
    <Select
      disabled={disabled}
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue>
          {selected?.badge ? <Badge variant="outline">{selected.label}</Badge> : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.badge ? (
                <Badge variant="outline">{item.label}</Badge>
              ) : (
                <span className="break-all whitespace-normal">{item.label}</span>
              )}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

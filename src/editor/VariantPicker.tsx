"use client";

import { useId } from "react";
import { sectionVariants } from "@/spec";
import type { SectionEntry } from "./outline";
import { UI, variantName } from "./strings";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FIELD, HELP, LABEL } from "./editor-ui";

export interface VariantPickerProps {
  /** The selected section, or `null` when none is. */
  section: SectionEntry | null;
  variant: string | null;
  onChange: (variant: string) => void;
}

/**
 * The layout (variant) of the selected section, as a Select (the arrow keys
 * and type-ahead work). The variants are
 * the closed list of the section's type (`sectionVariants`); changing one
 * keeps the content.
 */
export function VariantPicker({
  section,
  variant,
  onChange,
}: VariantPickerProps) {
  const id = useId();
  if (!section || variant === null) {
    return <p className={HELP}>{UI.variantNone}</p>;
  }
  const options: readonly string[] = sectionVariants[section.type];
  if (options.length < 2) {
    return <p className={HELP}>{UI.variantOnly(section.label)}</p>;
  }
  const items = options.map((option) => ({
    value: option,
    label: variantName(option),
  }));
  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {UI.variantLabel(section.label)}
      </FieldLabel>
      <Select
        items={items}
        value={variant}
        onValueChange={(next) => {
          if (typeof next === "string") onChange(next);
        }}
      >
        <SelectTrigger id={id} className="w-full min-w-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

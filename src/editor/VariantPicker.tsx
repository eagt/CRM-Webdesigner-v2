"use client";

import { useId } from "react";
import { sectionVariants } from "@/spec";
import type { SectionEntry } from "./outline";
import { UI, variantName } from "./strings";
import styles from "./editor.module.css";

export interface VariantPickerProps {
  /** The selected section, or `null` when none is. */
  section: SectionEntry | null;
  variant: string | null;
  onChange: (variant: string) => void;
}

/**
 * The layout (variant) of the selected section, as a native select: the
 * arrow keys, type-ahead and the phone's own picker all work. The variants are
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
    return <p className={styles.help}>{UI.variantNone}</p>;
  }
  const options: readonly string[] = sectionVariants[section.type];
  if (options.length < 2) {
    return <p className={styles.help}>{UI.variantOnly(section.label)}</p>;
  }
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {UI.variantLabel(section.label)}
      </label>
      <select
        id={id}
        className={styles.select}
        value={variant}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {variantName(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

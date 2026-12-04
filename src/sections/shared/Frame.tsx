import type { ReactNode } from "react";
import type { Section } from "@/spec";
import { headingId } from "./text";

interface FrameProps {
  section: Section;
  /** Block class, e.g. `hero`, and modifiers, e.g. `hero--split`. */
  className: string;
  children: ReactNode;
  /**
   * The region's name when the section has no heading (an optional heading,
   * e.g. testimonials): `aria-label` instead of `aria-labelledby`.
   */
  label?: string;
}

/**
 * The `<section>` of every section component: a labelled region (named by the
 * heading with `headingId(section.id)`) and the target of in-page links.
 */
export function Frame({ section, className, children, label }: FrameProps) {
  return (
    <section
      id={section.anchorId}
      className={`${className} section-base section-block`}
      aria-labelledby={label === undefined ? headingId(section.id) : undefined}
      aria-label={label}
    >
      {children}
    </section>
  );
}

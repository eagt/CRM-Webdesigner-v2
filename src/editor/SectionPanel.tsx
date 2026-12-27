"use client";

import { useId, useMemo, useState } from "react";
import type { DesignTokens, MediaItem, Section } from "@/spec";
import { SectionStylePanel } from "./SectionStylePanel";
import type { MediaEnv } from "./media-types";
import { ContentForm } from "./ContentForm";
import {
  fieldsFor,
  issueText,
  pathKey,
  pruneContent,
  type ContentIssue,
  type FormContext,
  type Json,
} from "./content-form";
import type { SectionEntry } from "./outline";
import type { ContentResult, SectionStylePatch } from "./transforms";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { HELP } from "./editor-ui";

export interface SectionPanelProps {
  /** The selected section, or `null`. */
  section: Section | null;
  entry: SectionEntry | null;
  context: FormContext;
  /** Offer a new content to the draft; the answer says if it was taken. */
  onContent: (
    sectionId: string,
    content: unknown,
    extra?: { addMedia?: MediaItem },
  ) => ContentResult;
  /** The media library and uploads (P4.4). */
  media?: MediaEnv;
  onVisible: (sectionId: string, visible: boolean) => void;
  /** The site's colours, what the section's own style is judged against (P3.16). */
  siteColors: DesignTokens["colors"];
  /** Change the section's own look (P3.16). */
  onStyle: (sectionId: string, patch: SectionStylePatch) => void;
  announce: (text: string) => void;
  /** May this person remove a custom section's blocks (the `delete` right, P8.3b)? */
  canRemoveBlocks?: boolean;
}

interface Local {
  /** What the form holds, valid or not. */
  content: Json;
  /** The section's content (as JSON) this was last in step with. */
  seen: string;
  issues: ContentIssue[];
}

/**
 * The side panel for the selected section: its copy as a form made from the
 * section type's content schema, and its visibility. Each change is offered
 * to the draft (`updateSectionContent`); when the schema accepts it the draft
 * and the preview change at once, otherwise the problems show next to the
 * fields, the draft keeps its last correct content, and what was typed stays
 * in the form so it can be fixed.
 */
export function SectionPanel(props: SectionPanelProps) {
  const { section, entry } = props;
  const headingId = useId();
  if (!section || !entry) {
    return (
      <FoldPanel headingId={headingId} heading={UI.form.panelHeading}>
        <p className={HELP}>{UI.form.selectFirst}</p>
      </FoldPanel>
    );
  }
  // Keyed: another section starts a fresh form.
  return (
    <SectionForm
      key={section.id}
      {...props}
      section={section}
      entry={entry}
      headingId={headingId}
    />
  );
}

function SectionForm({
  section,
  entry,
  context,
  onContent,
  media,
  onVisible,
  siteColors,
  onStyle,
  announce,
  canRemoveBlocks,
  headingId,
}: SectionPanelProps & {
  section: Section;
  entry: SectionEntry;
  headingId: string;
}) {
  const fields = useMemo(() => fieldsFor(section.type), [section.type]);
  const committed = JSON.stringify(section.content);
  const [local, setLocal] = useState<Local>({
    content: section.content as Json,
    seen: committed,
    issues: [],
  });
  const visibleId = useId();

  // The draft changed under the form (another edit, later an undo): start from it.
  let state = local;
  if (local.seen !== committed) {
    state = { content: section.content as Json, seen: committed, issues: [] };
    setLocal(state);
  }

  const errors = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const issue of state.issues) {
      const key = pathKey(issue.path);
      map.set(key, [...(map.get(key) ?? []), issueText(issue)]);
    }
    return map;
  }, [state.issues]);

  const change = (next: Json, extra?: { addMedia?: MediaItem }) => {
    const result = onContent(section.id, pruneContent(fields, next), extra);
    if (result.ok) {
      const saved = result.spec.pages
        .flatMap((page) => page.sections)
        .find((candidate) => candidate.id === section.id);
      setLocal({
        content: next,
        seen: JSON.stringify(saved?.content),
        issues: [],
      });
    } else {
      setLocal({
        content: next,
        seen: state.seen,
        issues: result.reason === "invalid" ? result.issues : [],
      });
    }
  };

  return (
    <FoldPanel
      headingId={headingId}
      heading={UI.form.heading(entry.label)}
      openKey={section.id}
    >
      {entry.drawn ? null : <p className={HELP}>{UI.form.notDrawnHere}</p>}
      <Field orientation="horizontal" className="min-h-9">
        <Checkbox
          id={visibleId}
          checked={section.visible}
          onCheckedChange={(checked) => onVisible(section.id, checked === true)}
        />
        <FieldLabel htmlFor={visibleId}>{UI.form.visibleLabel}</FieldLabel>
      </Field>
      <p className={HELP}>{UI.form.visibleHelp}</p>
      {fields.length === 0 ? (
        <p className={HELP}>{UI.form.nothingToEdit(entry.label)}</p>
      ) : (
        <ContentForm
          fields={fields}
          value={state.content}
          context={context}
          errors={errors}
          onChange={change}
          media={media}
          announce={announce}
          canRemoveBlocks={canRemoveBlocks}
        />
      )}
      <SectionStylePanel
        sectionLabel={entry.label}
        style={section.style}
        siteColors={siteColors}
        onStyle={(patch) => onStyle(section.id, patch)}
      />
    </FoldPanel>
  );
}

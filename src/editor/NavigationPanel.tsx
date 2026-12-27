"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SiteSpec } from "@/spec";
import { httpUrlSchema } from "@/spec/primitives";
import { CommitField } from "./CommitField";
import {
  addNavLink,
  moveNavLink,
  relabelNavLink,
  removeNavLink,
  setLayout,
  setStickyHeader,
  setNavTarget,
  type NavArea,
  type NavTarget,
  type SeoResult,
} from "./seo-transforms";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CheckField, EditorSelect } from "./EditorControls";
import {
  ACTION,
  BUTTONS,
  ENTRY,
  FIELD,
  GROUP,
  HELP,
  LABEL,
  LEGEND,
  UNAVAILABLE,
} from "./editor-ui";

const T = UI.nav;
const EXTERNAL = "external";

export interface NavigationPanelProps {
  /** May this person remove links (P5.7)? When not, the Remove buttons are disabled. */
  canRemove?: boolean;
  spec: SiteSpec;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
}

/** The header and footer links (P4.9). Targets are picked from the site's pages or typed as a web address. */
export function NavigationPanel({
  canRemove = true,
  spec,
  onSpec,
  announce,
}: NavigationPanelProps) {
  const headingId = useId();
  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={HELP}>{T.help}</p>
      {(["header", "footer"] as const).map((area) => (
        <LinkGroup
          key={area}
          area={area}
          spec={spec}
          onSpec={onSpec}
          announce={announce}
          canRemove={canRemove}
        />
      ))}
      {canRemove ? null : <p className={HELP}>{UI.rights.removeLinks}</p>}
    </FoldPanel>
  );
}

function targetName(spec: SiteSpec, target: NavTarget): string {
  return target.kind === "page"
    ? (spec.pages.find((page) => page.id === target.pageId)?.title ?? "")
    : target.url;
}

function PageSelect({
  id,
  label,
  spec,
  value,
  onChange,
}: {
  id: string;
  label: string;
  spec: SiteSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {label}
      </FieldLabel>
      <EditorSelect
        id={id}
        value={value}
        options={[
          ...spec.pages.map((page) => ({ value: page.id, label: page.title })),
          { value: EXTERNAL, label: T.externalOption },
        ]}
        onChange={onChange}
      />
    </Field>
  );
}

function LinkGroup({
  area,
  spec,
  onSpec,
  announce,
  canRemove = true,
}: NavigationPanelProps & { area: NavArea }) {
  const base = useId();
  const links = spec.navigation[area];
  const areaName = T.areaName[area];
  const areaTitle = T.areaTitle[area];
  const [newLabel, setNewLabel] = useState("");
  const [newChoice, setNewChoice] = useState(spec.pages[0]?.id ?? EXTERNAL);
  const [newUrl, setNewUrl] = useState("");
  const [problem, setProblem] = useState("");
  // After a move, focus follows the link to its new place.
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const focusMove = useRef<string | null>(null);
  useEffect(() => {
    if (focusMove.current === null) return;
    fieldset.current
      ?.querySelector<HTMLElement>(`[data-move="${focusMove.current}"]`)
      ?.focus();
    focusMove.current = null;
  });

  /** Take a result into the draft; say why not when refused. */
  const take = (result: SeoResult, said: string, key?: string): boolean => {
    if (!result.ok) {
      announce(result.reason === "unchanged" ? T.notChanged : T.notAllowed);
      return false;
    }
    onSpec(result.spec, key);
    announce(said);
    return true;
  };

  const choose = (index: number, value: string) => {
    const target: NavTarget =
      value === EXTERNAL
        ? { kind: "external", url: "https://example.com" }
        : { kind: "page", pageId: value };
    const label = links[index].label;
    take(
      setNavTarget(spec, area, index, target),
      T.retargeted(label, targetName(spec, target)),
    );
  };

  const add = () => {
    const external = newChoice === EXTERNAL;
    const target: NavTarget = external
      ? { kind: "external", url: newUrl.trim() }
      : { kind: "page", pageId: newChoice };
    if (
      external &&
      !httpUrlSchema.safeParse(target.kind === "external" && target.url).success
    ) {
      setProblem(T.badUrl);
      return;
    }
    const label = newLabel.trim() || (external ? "" : targetName(spec, target));
    if (label === "") {
      setProblem(T.emptyLabel);
      return;
    }
    if (
      take(
        addNavLink(spec, area, label, target),
        T.added(label, areaName, links.length + 1),
      )
    ) {
      setProblem("");
      setNewLabel("");
      setNewUrl("");
    }
  };

  return (
    <FieldSet ref={fieldset} className={GROUP}>
      <FieldLegend className={LEGEND}>{T[area]}</FieldLegend>
      {links.length === 0 ? <p className={HELP}>{T.none}</p> : null}
      {links.map((link, index) => {
        const value =
          link.target.kind === "page" ? link.target.pageId : EXTERNAL;
        return (
          // The index is the identity of a link: it has no id in the spec.
          <div key={index} className={ENTRY}>
            <CommitField
              label={T.labelOf(areaTitle, index + 1)}
              value={link.label}
              onCommit={(text) => {
                const result = relabelNavLink(spec, area, index, text);
                if (!result.ok)
                  return result.reason === "invalid" ? T.emptyLabel : null;
                onSpec(result.spec, `nav:${area}:${index}:label`);
                return null;
              }}
              onDone={(text) => announce(T.relabelled(text.trim()))}
            />
            <PageSelect
              id={`${base}-t${index}`}
              label={T.targetOf(areaTitle, index + 1)}
              spec={spec}
              value={value}
              onChange={(next) => choose(index, next)}
            />
            {link.target.kind === "external" ? (
              <CommitField
                label={T.urlOf(areaTitle, index + 1)}
                value={link.target.url}
                inputMode="url"
                onCommit={(text) => {
                  const result = setNavTarget(spec, area, index, {
                    kind: "external",
                    url: text.trim(),
                  });
                  if (!result.ok)
                    return result.reason === "unchanged" ? null : T.badUrl;
                  onSpec(result.spec, `nav:${area}:${index}:url`);
                  return null;
                }}
                onDone={() =>
                  announce(
                    T.retargeted(link.label, targetName(spec, link.target)),
                  )
                }
              />
            ) : null}
            <div className={BUTTONS}>
              <Button
                type="button"
                variant="outline"
                className={cn(ACTION, UNAVAILABLE)}
                aria-disabled={index === 0}
                aria-label={T.up(link.label)}
                data-move={`up-${index}`}
                onClick={() => {
                  if (index === 0) return;
                  focusMove.current = `up-${index - 1}`;
                  take(
                    moveNavLink(spec, area, index, -1),
                    T.moved(link.label, index, links.length),
                  );
                }}
              >
                {UI.moveUp}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={cn(ACTION, UNAVAILABLE)}
                aria-disabled={index === links.length - 1}
                aria-label={T.down(link.label)}
                data-move={`down-${index}`}
                onClick={() => {
                  if (index === links.length - 1) return;
                  focusMove.current = `down-${index + 1}`;
                  take(
                    moveNavLink(spec, area, index, 1),
                    T.moved(link.label, index + 2, links.length),
                  );
                }}
              >
                {UI.moveDown}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={ACTION}
                aria-label={T.remove(link.label, areaName)}
                disabled={!canRemove}
                onClick={() =>
                  take(
                    removeNavLink(spec, area, index),
                    T.removed(link.label, areaName),
                  )
                }
              >
                {T.removeShort}
              </Button>
            </div>
          </div>
        );
      })}

      <div className={ENTRY}>
        <Field className={FIELD}>
          <FieldLabel htmlFor={`${base}-nl`} className={LABEL}>
            {T.newLabel(areaName)}
          </FieldLabel>
          <Input
            id={`${base}-nl`}
            type="text"
            value={newLabel}
            autoComplete="off"
            aria-invalid={problem === T.emptyLabel || undefined}
            aria-describedby={problem ? `${base}-problem` : undefined}
            onChange={(event) => setNewLabel(event.target.value)}
          />
        </Field>
        <PageSelect
          id={`${base}-nt`}
          label={T.newTarget(areaName)}
          spec={spec}
          value={newChoice}
          onChange={setNewChoice}
        />
        {newChoice === EXTERNAL ? (
          <Field className={FIELD}>
            <FieldLabel htmlFor={`${base}-nu`} className={LABEL}>
              {T.newUrl(areaName)}
            </FieldLabel>
            <Input
              id={`${base}-nu`}
              type="text"
              inputMode="url"
              value={newUrl}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={problem === T.badUrl || undefined}
              aria-describedby={problem ? `${base}-problem` : undefined}
              onChange={(event) => setNewUrl(event.target.value)}
            />
          </Field>
        ) : null}
        {/* Said at once: the Add button keeps focus, so nothing else tells it. */}
        {problem ? (
          <FieldError id={`${base}-problem`} className="font-bold">
            {problem}
          </FieldError>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className={ACTION}
          onClick={add}
        >
          {T.add(areaName)}
        </Button>
      </div>
    </FieldSet>
  );
}

/**
 * The "One-page site" box: all pages on one page, the top menu showing one
 * part at a time. Sits under the page list, where the pages are chosen.
 */
export function OnePageToggle({
  spec,
  onSpec,
  announce,
}: Pick<NavigationPanelProps, "spec" | "onSpec" | "announce">) {
  const single = spec.meta.layout === "single";
  return (
    <div className="grid gap-1">
      <CheckField
        label={T.onePage}
        checked={single}
        onChange={(checked) => {
          const result = setLayout(spec, checked ? "single" : "pages");
          if (!result.ok) return;
          onSpec(result.spec);
          announce(T.onePageChanged(checked));
        }}
      />
      <p className={HELP}>{T.onePageHelp}</p>
    </div>
  );
}

/** The "Sticky header" box: the header stays at the top while the page scrolls. */
export function StickyHeaderToggle({
  spec,
  onSpec,
  announce,
}: Pick<NavigationPanelProps, "spec" | "onSpec" | "announce">) {
  return (
    <div className="grid gap-1">
      <CheckField
        label={T.stickyHeader}
        checked={spec.meta.stickyHeader === true}
        onChange={(checked) => {
          const result = setStickyHeader(spec, checked);
          if (!result.ok) return;
          onSpec(result.spec);
          announce(T.stickyHeaderChanged(checked));
        }}
      />
      <p className={HELP}>{T.stickyHeaderHelp}</p>
    </div>
  );
}

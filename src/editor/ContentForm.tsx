"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  blankValue,
  blockBlank,
  choiceBlank,
  getAt,
  pathKey,
  setAt,
  type Field,
  type FormContext,
  type Json,
  type Path,
} from "./content-form";
import { MediaField } from "./MediaField";
import type { MediaEnv } from "./media-types";
import type { MediaItem } from "@/spec";
import { UI } from "./strings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field as FormField,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ACTION,
  FIELD,
  GROUP,
  HELP,
  LABEL,
  LEGEND,
  READ_ONLY,
  REQUIRED_MARK,
  UNAVAILABLE,
} from "./editor-ui";

export interface ContentFormProps {
  fields: Field[];
  /** What the form holds now (may be mid-edit and not valid yet). */
  value: Json;
  context: FormContext;
  /** The problem of each field, by `pathKey`; `""` is the content as a whole. */
  errors: ReadonlyMap<string, string[]>;
  onChange: (next: Json, extra?: { addMedia?: MediaItem }) => void;
  /** The media library and uploads (P4.4). Without it, a media field only shows its id. */
  media?: MediaEnv;
  /** Said in the live region: an entry added or removed, a problem left behind. */
  announce: (text: string) => void;
  /**
   * May this person remove blocks of a custom section, and columns of a
   * columns block (the `delete` right, P8.3b)? The server checks it too.
   */
  canRemoveBlocks?: boolean;
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * The form of a section's content, drawn from its `Field`s (`fieldsFor`).
 * Every control has a visible label (a `legend` for a group), a required one
 * says "required" in words, and a problem is a text under the field that the
 * field points at (`aria-describedby`, `aria-invalid`), never colour alone.
 * Nothing here knows a section type.
 *
 * Focus stays where the person is: typing never moves it, an entry that is
 * added puts it on the entry's first field, and one that is removed puts it
 * on the button that adds one.
 */
export function ContentForm({
  fields,
  value,
  context,
  errors,
  onChange,
  media,
  announce,
  canRemoveBlocks = true,
}: ContentFormProps) {
  const base = useId();
  const focusAfter = useRef<(() => HTMLElement | null) | null>(null);

  useEffect(() => {
    const find = focusAfter.current;
    focusAfter.current = null;
    find?.()?.focus();
  });

  const idOf = (path: Path, part = "") =>
    `${base}-${pathKey(path).replace(/\./g, "-")}${part}`;
  const problems = (path: Path) => errors.get(pathKey(path)) ?? [];
  const set = (path: Path, next: unknown) =>
    onChange(setAt(value, path, next) as Json);

  const firstControl = (path: Path) => () =>
    document
      .getElementById(idOf(path, "-box"))
      ?.querySelector<HTMLElement>(
        "input, textarea, [role=combobox], [role=checkbox]",
      ) ?? null;
  const byId = (id: string) => () => document.getElementById(id);
  /** Removing anything inside a custom section's blocks is a delete. */
  const removeGated = (path: Path) =>
    !canRemoveBlocks && path.includes("blocks");

  /** The problems of one field and what its control points at. */
  function describe(path: Path, control = true) {
    const list = problems(path);
    return {
      // Only a control can be invalid; a fieldset just points at its problem.
      "aria-invalid": control && list.length > 0 ? true : undefined,
      "aria-describedby": list.length > 0 ? idOf(path, "-error") : undefined,
    } as const;
  }

  function errorText(path: Path) {
    const list = problems(path);
    if (list.length === 0) return null;
    return (
      <FieldError id={idOf(path, "-error")} role={undefined}>
        {list.join(" ")}
      </FieldError>
    );
  }

  /** Said when a control is left with a problem, so it is heard without moving focus. */
  const leave = (path: Path, label: string) => () => {
    const list = problems(path);
    if (list.length > 0) announce(UI.form.fieldProblem(label, list.join(" ")));
  };

  function labelText(field: Field) {
    return (
      <>
        {field.label}
        {field.required ? (
          <>
            {" "}
            <span className={REQUIRED_MARK}>({UI.form.requiredWord})</span>
          </>
        ) : null}
      </>
    );
  }

  function renderField(
    field: Field,
    path: Path,
    options: { name?: string; onRemove?: () => ReactNode } = {},
  ): ReactNode {
    const current = getAt(value, path);
    const label = options.name ?? field.label;

    switch (field.kind) {
      case "text": {
        const id = idOf(path);
        const common = {
          id,
          value: asText(current),
          onBlur: leave(path, label),
          ...describe(path),
          "aria-required": field.required ? true : undefined,
        };
        return (
          <FormField className={FIELD} key={pathKey(path)}>
            <FieldLabel htmlFor={id} className={LABEL}>
              {options.name ? options.name : labelText(field)}
            </FieldLabel>
            {field.multiline ? (
              <Textarea
                {...common}
                rows={4}
                onChange={(event) => set(path, event.target.value)}
              />
            ) : (
              <Input
                {...common}
                type={field.input}
                onChange={(event) => set(path, event.target.value)}
              />
            )}
            {errorText(path)}
          </FormField>
        );
      }

      case "toggle": {
        const id = idOf(path);
        return (
          <FormField
            orientation="horizontal"
            className="min-h-9"
            key={pathKey(path)}
          >
            <Checkbox
              id={id}
              checked={current === true}
              onCheckedChange={(checked) => set(path, checked === true)}
            />
            <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
          </FormField>
        );
      }

      case "reference": {
        if (field.refers === "media" && media) {
          const id = idOf(path);
          return (
            <MediaField
              key={pathKey(path)}
              label={options.name ?? labelText(field)}
              name={options.name ?? field.label}
              accepts={field.accepts ?? "image"}
              required={field.required}
              currentId={typeof current === "string" ? current : undefined}
              env={media}
              onPick={(mediaId, add) =>
                onChange(
                  setAt(value, path, mediaId) as Json,
                  add ? { addMedia: add } : undefined,
                )
              }
              onClear={() => set(path, undefined)}
              announce={announce}
              problems={problems(path)}
              errorId={`${id}-error`}
            />
          );
        }
        const id = idOf(path);
        const text = typeof current === "string" ? current : null;
        return (
          <FormField className={FIELD} key={pathKey(path)}>
            <FieldTitle id={`${id}-label`} className={LABEL}>
              {labelText(field)}
            </FieldTitle>
            <p aria-labelledby={`${id}-label`} className={READ_ONLY}>
              {text ? UI.form.referenceCurrent(text) : UI.form.referenceNone}
            </p>
            <p className={HELP}>{UI.form.reference[field.refers]}</p>
            {errorText(path)}
          </FormField>
        );
      }

      case "page": {
        const id = idOf(path);
        const known = context.pages.some((page) => page.id === current);
        return (
          <FormField className={FIELD} key={pathKey(path)}>
            <FieldLabel htmlFor={id} className={LABEL}>
              {labelText(field)}
            </FieldLabel>
            <Select
              items={context.pages.map((page) => ({
                value: page.id,
                label: page.title,
              }))}
              value={known ? (current as string) : null}
              onValueChange={(next) => {
                if (typeof next === "string") set(path, next);
              }}
            >
              <SelectTrigger
                id={id}
                className="w-full min-w-0"
                onBlur={leave(path, label)}
                {...describe(path)}
              >
                <SelectValue placeholder={UI.form.choosePage} />
              </SelectTrigger>
              <SelectContent>
                {context.pages.map((page) => (
                  <SelectItem key={page.id} value={page.id}>
                    {page.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorText(path)}
          </FormField>
        );
      }

      case "group": {
        const present = typeof current === "object" && current !== null;
        if (!field.required && !present) {
          return (
            <div key={pathKey(path)}>
              <Button
                variant="outline"
                type="button"
                id={idOf(path, "-add")}
                className={ACTION}
                onClick={() => {
                  focusAfter.current = firstControl(path);
                  set(path, blankValue(field, context));
                  announce(UI.form.added(label));
                }}
              >
                {UI.form.add(label)}
              </Button>
            </div>
          );
        }
        return (
          <FieldSet
            className={GROUP}
            id={idOf(path, "-box")}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <FieldLegend className={LEGEND}>
              {options.name ?? labelText(field)}
            </FieldLegend>
            {errorText(path)}
            {field.fields.map((child) =>
              renderField(child, [...path, child.key]),
            )}
            {options.onRemove ? (
              options.onRemove()
            ) : field.required ? null : (
              <Button
                variant="outline"
                type="button"
                className={ACTION}
                onClick={() => {
                  focusAfter.current = byId(idOf(path, "-add"));
                  set(path, undefined);
                  announce(UI.form.removed(label));
                }}
              >
                {UI.form.remove(label)}
              </Button>
            )}
          </FieldSet>
        );
      }

      case "list": {
        const entries = Array.isArray(current) ? (current as unknown[]) : [];
        const atMin = entries.length <= field.min;
        const atMax = field.max !== undefined && entries.length >= field.max;
        const noRemove = removeGated(path);
        return (
          <FieldSet
            className={GROUP}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <FieldLegend className={LEGEND}>{labelText(field)}</FieldLegend>
            {errorText(path)}
            {entries.map((_, index) => {
              const entryPath = [...path, index];
              const name = UI.form.entry(field.itemName, index + 1);
              const remove = () => {
                const addId = idOf(path, "-add");
                if (noRemove) return null;
                return (
                  <>
                    <Button
                      variant="outline"
                      type="button"
                      className={cn(ACTION, UNAVAILABLE)}
                      aria-disabled={atMin ? true : undefined}
                      aria-describedby={
                        atMin ? idOf(entryPath, "-why") : undefined
                      }
                      onClick={() => {
                        if (atMin) return;
                        focusAfter.current = byId(addId);
                        set(
                          path,
                          entries.filter((__, i) => i !== index),
                        );
                        announce(UI.form.removed(name));
                      }}
                    >
                      {UI.form.remove(name)}
                    </Button>
                    {atMin ? (
                      <span id={idOf(entryPath, "-why")} className={HELP}>
                        {UI.form.removeNeeded(field.min)}
                      </span>
                    ) : null}
                  </>
                );
              };
              if (field.item.kind === "group") {
                return renderField(field.item, entryPath, {
                  name,
                  onRemove: remove,
                });
              }
              return (
                <div className="grid gap-2" key={pathKey(entryPath)}>
                  {renderField(field.item, entryPath, { name })}
                  {remove()}
                </div>
              );
            })}
            {atMax ? null : (
              <Button
                variant="outline"
                type="button"
                id={idOf(path, "-add")}
                className={ACTION}
                onClick={() => {
                  const created = blankValue(field.item, context);
                  const at = [...path, entries.length];
                  focusAfter.current =
                    field.item.kind === "group"
                      ? firstControl(at)
                      : byId(idOf(at));
                  set(path, [...entries, created]);
                  announce(
                    UI.form.added(
                      UI.form.entry(field.itemName, entries.length + 1),
                    ),
                  );
                }}
              >
                {entries.length === 0
                  ? UI.form.add(field.itemName)
                  : UI.form.addAnother(field.itemName)}
              </Button>
            )}
          </FieldSet>
        );
      }

      case "blocks":
        return renderBlocks(field, path, current);

      case "choice": {
        const id = idOf(path);
        const chosenValue = asText(
          (current as Json | undefined)?.[field.discriminator],
        );
        const chosen = field.options.find(
          (option) => option.value === chosenValue,
        );
        return (
          <FieldSet
            className={GROUP}
            id={idOf(path, "-box")}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <FieldLegend className={LEGEND}>{labelText(field)}</FieldLegend>
            {errorText(path)}
            <FormField className={FIELD}>
              <FieldLabel htmlFor={id} className={LABEL}>
                {UI.form.choiceLabel}
              </FieldLabel>
              <KindSelect
                id={id}
                value={chosenValue}
                options={field.options}
                onChange={(next) =>
                  set(path, choiceBlank(field, next, context))
                }
              />
            </FormField>
            {chosen?.fields.map((child) =>
              renderField(child, [...path, child.key]),
            )}
          </FieldSet>
        );
      }
    }
  }

  /**
   * A custom section's blocks (P8.3b): each block in a group named by its
   * position and kind, with its kind's fields (the kind never changes), Move
   * Up, Move Down and, with the delete right, Remove; at the end a choice of
   * kind and Add Block. Focus follows a moved block's button, goes into a
   * new block, and to Add Block after a remove.
   */
  function renderBlocks(
    field: Extract<Field, { kind: "blocks" }>,
    path: Path,
    current: unknown,
  ): ReactNode {
    const entries = Array.isArray(current) ? (current as Json[]) : [];
    const kindId = idOf(path, "-kind");
    const addId = idOf(path, "-add");
    const mayRemove = !removeGated(path);
    const optionOf = (entry: Json | undefined) =>
      field.options.find(
        (option) => option.value === asText(entry?.[field.discriminator]),
      );
    const nameAt = (index: number, entry: Json | undefined) =>
      UI.blocks.name(
        index + 1,
        optionOf(entry)?.label ?? asText(entry?.[field.discriminator]),
      );
    const move = (from: number, to: number, button: "-up" | "-down") => {
      const next = [...entries];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      focusAfter.current = byId(idOf([...path, to], button));
      set(path, next);
      announce(
        UI.blocks.moved(optionOf(moved)?.label ?? "", to + 1, entries.length),
      );
    };
    return (
      <FieldSet
        className={GROUP}
        key={pathKey(path)}
        id={idOf(path, "-box")}
        {...describe(path, false)}
      >
        <FieldLegend className={LEGEND}>{field.label}</FieldLegend>
        {errorText(path)}
        {entries.map((entry, index) => {
          const entryPath = [...path, index];
          const name = nameAt(index, entry);
          const first = index === 0;
          const last = index === entries.length - 1;
          return (
            <FieldSet
              className={GROUP}
              key={pathKey(entryPath)}
              id={idOf(entryPath, "-box")}
              {...describe(entryPath, false)}
            >
              <FieldLegend className={LEGEND}>{name}</FieldLegend>
              {errorText(entryPath)}
              {optionOf(entry)?.fields.map((child) =>
                renderField(child, [...entryPath, child.key]),
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  type="button"
                  id={idOf(entryPath, "-up")}
                  className={cn(ACTION, UNAVAILABLE)}
                  aria-disabled={first ? true : undefined}
                  aria-label={`${UI.moveUp}: ${name}`}
                  onClick={() => {
                    if (!first) move(index, index - 1, "-up");
                  }}
                >
                  {UI.moveUp}
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  id={idOf(entryPath, "-down")}
                  className={cn(ACTION, UNAVAILABLE)}
                  aria-disabled={last ? true : undefined}
                  aria-label={`${UI.moveDown}: ${name}`}
                  onClick={() => {
                    if (!last) move(index, index + 1, "-down");
                  }}
                >
                  {UI.moveDown}
                </Button>
                {mayRemove ? (
                  <Button
                    variant="outline"
                    type="button"
                    className={ACTION}
                    aria-label={`${UI.blocks.remove}: ${name}`}
                    onClick={() => {
                      focusAfter.current = byId(addId);
                      set(
                        path,
                        entries.filter((_, i) => i !== index),
                      );
                      announce(UI.form.removed(name));
                    }}
                  >
                    {UI.blocks.remove}
                  </Button>
                ) : null}
              </div>
            </FieldSet>
          );
        })}
        {mayRemove ? null : <p className={HELP}>{UI.blocks.noRemove}</p>}
        <BlockAdder
          kindId={kindId}
          addId={addId}
          options={field.options}
          onAdd={(kind) => {
            const created = blockBlank(field, kind, context);
            focusAfter.current = firstControl([...path, entries.length]);
            set(path, [...entries, created]);
            announce(UI.form.added(nameAt(entries.length, created)));
          }}
        />
      </FieldSet>
    );
  }

  const whole = problems([]);
  const total = [...errors.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <p className={HELP}>{UI.form.requiredNote}</p>
      {total > 0 ? (
        <Alert
          variant="destructive"
          role={undefined}
          id={`${base}-summary`}
          className="font-bold"
        >
          <p className="m-0">{UI.form.problems(total)}</p>
          {whole.length > 0 ? (
            <ul className="m-0 ps-4">
              {whole.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {fields.map((field) => renderField(field, [field.key]))}
    </div>
  );
}

/** A Select of kinds (a choice's options, a block's kinds), controlled by its parent. */
function KindSelect({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger id={id} className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The kind of block to add and the Add Block button: the kind is held here, not read from the page. */
function BlockAdder({
  kindId,
  addId,
  options,
  onAdd,
}: {
  kindId: string;
  addId: string;
  options: { value: string; label: string }[];
  onAdd: (kind: string) => void;
}) {
  const [kind, setKind] = useState(options[0]?.value ?? "");
  return (
    <>
      <FormField className={FIELD}>
        <FieldLabel htmlFor={kindId} className={LABEL}>
          {UI.blocks.kindLabel}
        </FieldLabel>
        <KindSelect
          id={kindId}
          value={kind}
          options={options}
          onChange={setKind}
        />
      </FormField>
      <Button
        type="button"
        variant="outline"
        id={addId}
        className={ACTION}
        onClick={() => {
          if (kind) onAdd(kind);
        }}
      >
        {UI.blocks.add}
      </Button>
    </>
  );
}

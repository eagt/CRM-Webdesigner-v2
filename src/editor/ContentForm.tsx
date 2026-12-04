"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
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
import styles from "./editor.module.css";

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
      ?.querySelector<HTMLElement>("input, textarea, select") ?? null;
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
      <p id={idOf(path, "-error")} className={styles.errorText}>
        {list.join(" ")}
      </p>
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
            <span className={styles.requiredMark}>
              ({UI.form.requiredWord})
            </span>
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
          className: field.multiline ? styles.textarea : styles.input,
          value: asText(current),
          onBlur: leave(path, label),
          ...describe(path),
          "aria-required": field.required ? true : undefined,
        };
        return (
          <div className={styles.field} key={pathKey(path)}>
            <label htmlFor={id} className={styles.label}>
              {options.name ? options.name : labelText(field)}
            </label>
            {field.multiline ? (
              <textarea
                {...common}
                rows={4}
                onChange={(event) => set(path, event.target.value)}
              />
            ) : (
              <input
                {...common}
                type={field.input}
                onChange={(event) => set(path, event.target.value)}
              />
            )}
            {errorText(path)}
          </div>
        );
      }

      case "toggle": {
        const id = idOf(path);
        return (
          <div className={styles.check} key={pathKey(path)}>
            <input
              id={id}
              type="checkbox"
              checked={current === true}
              onChange={(event) => set(path, event.target.checked)}
            />
            <label htmlFor={id}>{field.label}</label>
          </div>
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
          <div className={styles.field} key={pathKey(path)}>
            <span id={`${id}-label`} className={styles.label}>
              {labelText(field)}
            </span>
            <p aria-labelledby={`${id}-label`} className={styles.readOnly}>
              {text ? UI.form.referenceCurrent(text) : UI.form.referenceNone}
            </p>
            <p className={styles.help}>{UI.form.reference[field.refers]}</p>
            {errorText(path)}
          </div>
        );
      }

      case "page": {
        const id = idOf(path);
        const known = context.pages.some((page) => page.id === current);
        return (
          <div className={styles.field} key={pathKey(path)}>
            <label htmlFor={id} className={styles.label}>
              {labelText(field)}
            </label>
            <select
              id={id}
              className={styles.select}
              value={known ? (current as string) : ""}
              onBlur={leave(path, label)}
              onChange={(event) => set(path, event.target.value)}
              {...describe(path)}
            >
              {known ? null : (
                <option value="" disabled>
                  {UI.form.choosePage}
                </option>
              )}
              {context.pages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.title}
                </option>
              ))}
            </select>
            {errorText(path)}
          </div>
        );
      }

      case "group": {
        const present = typeof current === "object" && current !== null;
        if (!field.required && !present) {
          return (
            <div key={pathKey(path)}>
              <button
                type="button"
                id={idOf(path, "-add")}
                className={styles.add}
                onClick={() => {
                  focusAfter.current = firstControl(path);
                  set(path, blankValue(field, context));
                  announce(UI.form.added(label));
                }}
              >
                {UI.form.add(label)}
              </button>
            </div>
          );
        }
        return (
          <fieldset
            className={styles.group}
            id={idOf(path, "-box")}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <legend className={styles.legend}>
              {options.name ?? labelText(field)}
            </legend>
            {errorText(path)}
            {field.fields.map((child) =>
              renderField(child, [...path, child.key]),
            )}
            {options.onRemove ? (
              options.onRemove()
            ) : field.required ? null : (
              <button
                type="button"
                className={styles.move}
                onClick={() => {
                  focusAfter.current = byId(idOf(path, "-add"));
                  set(path, undefined);
                  announce(UI.form.removed(label));
                }}
              >
                {UI.form.remove(label)}
              </button>
            )}
          </fieldset>
        );
      }

      case "list": {
        const entries = Array.isArray(current) ? (current as unknown[]) : [];
        const atMin = entries.length <= field.min;
        const atMax = field.max !== undefined && entries.length >= field.max;
        const noRemove = removeGated(path);
        return (
          <fieldset
            className={styles.group}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <legend className={styles.legend}>{labelText(field)}</legend>
            {errorText(path)}
            {entries.map((_, index) => {
              const entryPath = [...path, index];
              const name = UI.form.entry(field.itemName, index + 1);
              const remove = () => {
                const addId = idOf(path, "-add");
                if (noRemove) return null;
                return (
                  <>
                    <button
                      type="button"
                      className={styles.move}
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
                    </button>
                    {atMin ? (
                      <span
                        id={idOf(entryPath, "-why")}
                        className={styles.itemMeta}
                      >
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
                <div className={styles.entry} key={pathKey(entryPath)}>
                  {renderField(field.item, entryPath, { name })}
                  {remove()}
                </div>
              );
            })}
            {atMax ? null : (
              <button
                type="button"
                id={idOf(path, "-add")}
                className={styles.add}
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
              </button>
            )}
          </fieldset>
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
          <fieldset
            className={styles.group}
            id={idOf(path, "-box")}
            key={pathKey(path)}
            {...describe(path, false)}
          >
            <legend className={styles.legend}>{labelText(field)}</legend>
            {errorText(path)}
            <div className={styles.field}>
              <label htmlFor={id} className={styles.label}>
                {UI.form.choiceLabel}
              </label>
              <select
                id={id}
                className={styles.select}
                value={chosenValue}
                onChange={(event) =>
                  set(path, choiceBlank(field, event.target.value, context))
                }
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {chosen?.fields.map((child) =>
              renderField(child, [...path, child.key]),
            )}
          </fieldset>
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
      <fieldset
        className={styles.group}
        key={pathKey(path)}
        id={idOf(path, "-box")}
        {...describe(path, false)}
      >
        <legend className={styles.legend}>{field.label}</legend>
        {errorText(path)}
        {entries.map((entry, index) => {
          const entryPath = [...path, index];
          const name = nameAt(index, entry);
          const first = index === 0;
          const last = index === entries.length - 1;
          return (
            <fieldset
              className={styles.group}
              key={pathKey(entryPath)}
              id={idOf(entryPath, "-box")}
              {...describe(entryPath, false)}
            >
              <legend className={styles.legend}>{name}</legend>
              {errorText(entryPath)}
              {optionOf(entry)?.fields.map((child) =>
                renderField(child, [...entryPath, child.key]),
              )}
              <div className={styles.moves}>
                <button
                  type="button"
                  id={idOf(entryPath, "-up")}
                  className={styles.move}
                  aria-disabled={first ? true : undefined}
                  aria-label={`${UI.moveUp}: ${name}`}
                  onClick={() => {
                    if (!first) move(index, index - 1, "-up");
                  }}
                >
                  {UI.moveUp}
                </button>
                <button
                  type="button"
                  id={idOf(entryPath, "-down")}
                  className={styles.move}
                  aria-disabled={last ? true : undefined}
                  aria-label={`${UI.moveDown}: ${name}`}
                  onClick={() => {
                    if (!last) move(index, index + 1, "-down");
                  }}
                >
                  {UI.moveDown}
                </button>
                {mayRemove ? (
                  <button
                    type="button"
                    className={styles.move}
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
                  </button>
                ) : null}
              </div>
            </fieldset>
          );
        })}
        {mayRemove ? null : <p className={styles.help}>{UI.blocks.noRemove}</p>}
        <div className={styles.field}>
          <label htmlFor={kindId} className={styles.label}>
            {UI.blocks.kindLabel}
          </label>
          <select
            id={kindId}
            className={styles.select}
            defaultValue={field.options[0]?.value}
          >
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          id={addId}
          className={styles.add}
          onClick={() => {
            const select = document.getElementById(
              kindId,
            ) as HTMLSelectElement | null;
            const kind = select?.value ?? field.options[0]?.value;
            if (!kind) return;
            const created = blockBlank(field, kind, context);
            focusAfter.current = firstControl([...path, entries.length]);
            set(path, [...entries, created]);
            announce(UI.form.added(nameAt(entries.length, created)));
          }}
        >
          {UI.blocks.add}
        </button>
      </fieldset>
    );
  }

  const whole = problems([]);
  const total = [...errors.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  );

  return (
    <div className={styles.form}>
      <p className={styles.help}>{UI.form.requiredNote}</p>
      {total > 0 ? (
        <div className={styles.problems} id={`${base}-summary`}>
          <p>{UI.form.problems(total)}</p>
          {whole.length > 0 ? (
            <ul>
              {whole.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {fields.map((field) => renderField(field, [field.key]))}
    </div>
  );
}

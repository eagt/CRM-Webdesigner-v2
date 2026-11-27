"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import {
  blankValue,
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
          </fieldset>
        );
      }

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

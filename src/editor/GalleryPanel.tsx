"use client";

import { useEffect, useId, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { FoldPanel } from "./FoldPanel";
import {
  addGalleryItem,
  moveGalleryItem,
  removeGalleryItem,
  setGalleryCaption,
} from "./gallery-transforms";
import { MediaField } from "./MediaField";
import { itemName, type MediaEnv } from "./media-types";
import type { EditResult } from "./transforms";
import { UI } from "./strings";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ACTION,
  BUTTONS,
  ENTRY,
  FIELD,
  HELP,
  LABEL,
  LIST,
  UNAVAILABLE,
} from "./editor-ui";

const T = UI.gallery;

export interface GalleryPanelProps {
  spec: SiteSpec;
  galleryId: string;
  /** May this person remove items (the `delete` right)? */
  canRemove: boolean;
  media: MediaEnv;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
}

/**
 * The items of the selected gallery section's gallery (P8.2b): a caption
 * for each, Move Up and Move Down, Remove (with `delete` only), and a picker
 * to add an image or video from the library or a new upload. A gallery is
 * site-wide content, so the shell opens this panel only with site-wide
 * rights. Focus follows a moved item's button, as in the navigation panel.
 */
export function GalleryPanel({
  spec,
  galleryId,
  canRemove,
  media,
  onSpec,
  announce,
}: GalleryPanelProps) {
  const headingId = useId();
  const list = useRef<HTMLOListElement>(null);
  const focusMove = useRef<string | null>(null);
  useEffect(() => {
    if (focusMove.current === null) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-move="${focusMove.current}"]`)
      ?.focus();
    focusMove.current = null;
  });

  const gallery = spec.galleries.find((g) => g.id === galleryId);
  if (!gallery) return null;
  const items = gallery.items;
  const nameOf = (mediaId: string) => {
    const item = spec.mediaLibrary.find((m) => m.id === mediaId);
    return item ? itemName(item) : mediaId;
  };
  const take = (result: EditResult, said: string, key?: string) => {
    if (!result.ok) return;
    onSpec(result.spec, key);
    if (said) announce(said);
  };

  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={HELP}>{T.help}</p>
      {items.length === 0 ? <p className={HELP}>{T.empty}</p> : null}
      <ol ref={list} className={cn(LIST, "gap-3")}>
        {items.map((item, index) => {
          const name = nameOf(item.mediaId);
          const label = T.itemLabel(index + 1, name);
          const captionId = `${headingId}-caption-${index}`;
          return (
            <li key={`${index}-${item.mediaId}`} className={ENTRY}>
              <p className="m-0 font-bold [overflow-wrap:anywhere]">{label}</p>
              <Field className={FIELD}>
                <FieldLabel htmlFor={captionId} className={LABEL}>
                  {T.captionOf(index + 1)}
                </FieldLabel>
                <Input
                  id={captionId}
                  value={item.caption ?? ""}
                  onChange={(event) =>
                    take(
                      setGalleryCaption(
                        spec,
                        galleryId,
                        index,
                        event.target.value,
                      ),
                      "",
                      `gallery:${galleryId}:${index}:caption`,
                    )
                  }
                />
              </Field>
              <div className={BUTTONS}>
                <Button
                  type="button"
                  variant="outline"
                  className={cn(ACTION, UNAVAILABLE)}
                  aria-disabled={index === 0}
                  aria-label={`${UI.moveUp}: ${label}`}
                  data-move={`up-${index}`}
                  onClick={() => {
                    if (index === 0) return;
                    focusMove.current = `up-${index - 1}`;
                    take(
                      moveGalleryItem(spec, galleryId, index, index - 1),
                      T.moved(name, index, items.length),
                    );
                  }}
                >
                  {UI.moveUp}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className={cn(ACTION, UNAVAILABLE)}
                  aria-disabled={index === items.length - 1}
                  aria-label={`${UI.moveDown}: ${label}`}
                  data-move={`down-${index}`}
                  onClick={() => {
                    if (index === items.length - 1) return;
                    focusMove.current = `down-${index + 1}`;
                    take(
                      moveGalleryItem(spec, galleryId, index, index + 1),
                      T.moved(name, index + 2, items.length),
                    );
                  }}
                >
                  {UI.moveDown}
                </Button>
                {canRemove ? (
                  <Button
                    type="button"
                    variant="outline"
                    className={ACTION}
                    aria-label={`${T.remove}: ${label}`}
                    onClick={() =>
                      take(
                        removeGalleryItem(spec, galleryId, index),
                        T.removed(name),
                      )
                    }
                  >
                    {T.remove}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {canRemove ? null : <p className={HELP}>{T.noRemove}</p>}
      <MediaField
        label={T.add}
        name={T.add}
        accepts="any"
        required={false}
        currentId={undefined}
        env={media}
        // The picker itself announces the choice.
        onPick={(mediaId, add) =>
          take(addGalleryItem(spec, galleryId, mediaId, add), "")
        }
        onClear={() => undefined}
        announce={announce}
        problems={[]}
        errorId={`${headingId}-add-error`}
      />
    </FoldPanel>
  );
}

import type { ColumnBlock, CustomBlock } from "@/spec";
import { findImage } from "../context";
import { LinkButton } from "../shared/Button";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionContext, SectionProps, VariantMap } from "../types";

type Props = SectionProps<"custom">;
type ButtonBlock = Extract<ColumnBlock, { kind: "button" }>;

/** The blocks, with each run of buttons that follow each other as one row. */
function grouped<B extends CustomBlock>(
  blocks: readonly B[],
): { at: number; item: B | ButtonBlock[] }[] {
  const out: { at: number; item: B | ButtonBlock[] }[] = [];
  blocks.forEach((block, at) => {
    const last = out[out.length - 1];
    if (block.kind !== "button") out.push({ at, item: block });
    else if (last && Array.isArray(last.item)) last.item.push(block);
    else out.push({ at, item: [block] });
  });
  return out;
}

/** The place of the first heading in reading order (`"3"`, `"4.1.0"`), or `null`. */
function firstHeading(blocks: readonly CustomBlock[]): string | null {
  for (const [i, block] of blocks.entries()) {
    if (block.kind === "heading") return `${i}`;
    if (block.kind !== "columns") continue;
    for (const [c, column] of block.columns.entries()) {
      const j = column.blocks.findIndex((inner) => inner.kind === "heading");
      if (j >= 0) return `${i}.${c}.${j}`;
    }
  }
  return null;
}

interface Draw {
  sectionId: string;
  context: SectionContext;
  /** Which heading names the section (gets `headingId`). */
  named: string | null;
}

function Block({
  block,
  place,
  level,
  draw,
}: {
  block: ColumnBlock;
  place: string;
  level: 2 | 3;
  draw: Draw;
}) {
  switch (block.kind) {
    case "heading": {
      const Tag = level === 2 ? "h2" : "h3";
      return (
        <Tag
          id={place === draw.named ? headingId(draw.sectionId) : undefined}
          className={level === 2 ? "section-heading" : "section-subheading"}
        >
          {block.heading}
        </Tag>
      );
    }
    case "text":
      return (
        <div className="custom__text section-stack">
          {paragraphs(block.body).map((text, i) => (
            <p key={i} className="section-text">
              {text}
            </p>
          ))}
        </div>
      );
    case "image": {
      const image = findImage(draw.context, block.image);
      return image ? (
        <Visual item={image} context={draw.context} className="custom__image" />
      ) : null;
    }
    case "button":
      // Buttons are drawn in rows by `Blocks`.
      return null;
  }
}

/** One row of buttons: the first in the site's button style, the rest outlined. */
function Buttons({
  buttons,
  context,
}: {
  buttons: ButtonBlock[];
  context: SectionContext;
}) {
  return (
    <div className="section-actions">
      {buttons.map((button, i) => (
        <LinkButton
          key={i}
          button={button}
          context={context}
          look={i === 0 ? "primary" : "secondary"}
        />
      ))}
    </div>
  );
}

/**
 * A section built from blocks (P8.3): headings, text, images, buttons and
 * one level of columns, in the order of the spec. A heading at the top level
 * is an `h2`; in a column it is an `h3` when a heading came before the
 * columns, an `h2` otherwise, so levels never skip. The first heading names
 * the region; with none, it is named in words. With no blocks (a section
 * stored before P8.3) it draws nothing.
 */
function CustomDefault({ section, context }: Props) {
  const blocks = section.content.blocks;
  if (blocks.length === 0) return null;
  const named = firstHeading(blocks);
  const draw: Draw = { sectionId: section.id, context, named };
  const headingBefore = (at: number) =>
    blocks.slice(0, at).some((block) => block.kind === "heading");

  return (
    <Frame
      section={section}
      className="custom"
      label={named === null ? uiText.custom : undefined}
    >
      <div className="section-container">
        <div className="custom__body section-stack">
          {grouped(blocks).map(({ at, item }) => {
            if (Array.isArray(item))
              return <Buttons key={at} buttons={item} context={context} />;
            if (item.kind !== "columns")
              return (
                <Block
                  key={at}
                  block={item}
                  place={`${at}`}
                  level={2}
                  draw={draw}
                />
              );
            const level = headingBefore(at) ? 3 : 2;
            return (
              <div
                key={at}
                className={`custom__columns custom__columns--${item.columns.length}`}
              >
                {item.columns.map((column, c) => (
                  <div key={c} className="custom__column section-stack">
                    {grouped(column.blocks).map((inner) =>
                      Array.isArray(inner.item) ? (
                        <Buttons
                          key={inner.at}
                          buttons={inner.item}
                          context={context}
                        />
                      ) : (
                        <Block
                          key={inner.at}
                          block={inner.item}
                          place={`${at}.${c}.${inner.at}`}
                          level={level}
                          draw={draw}
                        />
                      ),
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </Frame>
  );
}

export const customVariants: VariantMap<"custom"> = {
  default: CustomDefault,
};

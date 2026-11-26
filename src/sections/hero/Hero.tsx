import type { SectionOf } from "@/spec";
import { findMedia } from "../context";
import { LinkButton } from "../shared/Button";
import { Frame } from "../shared/Frame";
import { headingId } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

/**
 * The page's one `h1`. A hero always renders its heading as `h1`; every other
 * section starts at `h2`.
 */
function HeroCopy({ section, context }: SectionProps<"hero">) {
  const c = section.content;
  return (
    <div className="hero__copy section-stack">
      <h1 id={headingId(section.id)} className="hero__title">
        {c.heading}
      </h1>
      {c.subheading ? (
        <p className="section-text section-text--lead">{c.subheading}</p>
      ) : null}
      {c.primaryButton || c.secondaryButton ? (
        <div className="section-actions">
          {c.primaryButton ? (
            <LinkButton button={c.primaryButton} context={context} />
          ) : null}
          {c.secondaryButton ? (
            <LinkButton
              button={c.secondaryButton}
              context={context}
              look="secondary"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Heading and buttons in the middle; the visual under them. */
function HeroCentered(props: SectionProps<"hero">) {
  const visual = findMedia(props.context, props.section.content.visual);
  return (
    <Frame section={props.section} className="hero hero--centered">
      <div className="section-container hero__inner">
        <HeroCopy {...props} />
        {visual ? (
          <Visual
            item={visual}
            context={props.context}
            priority
            className="hero__visual"
          />
        ) : null}
      </div>
    </Frame>
  );
}

/** Text on one side, the visual on the other (stacked on a phone). */
function HeroSplit(props: SectionProps<"hero">) {
  const visual = findMedia(props.context, props.section.content.visual);
  return (
    <Frame
      section={props.section}
      className={`hero hero--split${visual ? "" : " hero--no-visual"}`}
    >
      <div className="section-container hero__inner">
        <HeroCopy {...props} />
        {visual ? (
          <Visual
            item={visual}
            context={props.context}
            priority
            className="hero__visual"
          />
        ) : null}
      </div>
    </Frame>
  );
}

/**
 * The visual fills the section behind the text. An image (or a video's poster)
 * is a decorative backdrop (empty alt: the heading says what the section is
 * about) and the text sits on a panel tinted with the page background, so its
 * contrast does not depend on the photo. A video file or embed is not played
 * behind the text (that would be autoplay with no way to pause it); it is
 * shown under the text with its own controls.
 */
function HeroBackground(props: SectionProps<"hero">) {
  const { section, context } = props;
  const visual = findMedia(context, section.content.visual);
  const backdrop =
    visual?.kind === "image"
      ? visual
      : visual?.kind === "video" && visual.poster
        ? context.media[visual.poster]
        : undefined;
  return (
    <Frame section={section} className="hero hero--background">
      {backdrop?.kind === "image" ? (
        <Visual
          item={backdrop}
          context={context}
          decorative
          priority
          className="hero__backdrop"
        />
      ) : null}
      <div className="section-container hero__inner">
        <div className="hero__panel">
          <HeroCopy {...props} />
          {visual?.kind === "video" ? (
            <Visual item={visual} context={context} className="hero__visual" />
          ) : null}
        </div>
      </div>
    </Frame>
  );
}

export const heroVariants: VariantMap<"hero"> = {
  centered: HeroCentered,
  split: HeroSplit,
  background: HeroBackground,
};

export type HeroSection = SectionOf<"hero">;

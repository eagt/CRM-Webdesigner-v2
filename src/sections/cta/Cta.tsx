import { findMedia } from "../context";
import { LinkButton } from "../shared/Button";
import { Frame } from "../shared/Frame";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"cta">;

function CtaCopy({ section, context }: Props) {
  const c = section.content;
  return (
    <div className="cta__copy section-stack">
      <h2 id={headingId(section.id)} className="section-heading">
        {c.heading}
      </h2>
      {c.body
        ? paragraphs(c.body).map((text, i) => (
            <p key={i} className="section-text section-text--lead">
              {text}
            </p>
          ))
        : null}
      <div className="section-actions">
        <LinkButton button={c.primaryButton} context={context} />
        {c.secondaryButton ? (
          <LinkButton
            button={c.secondaryButton}
            context={context}
            look="secondary"
          />
        ) : null}
      </div>
    </div>
  );
}

/** Banner: heading, text and buttons centred across the page. No visual. */
function CtaBanner(props: Props) {
  return (
    <Frame section={props.section} className="cta cta--banner">
      <div className="section-container">
        <CtaCopy {...props} />
      </div>
    </Frame>
  );
}

/** Card: a tinted card with the copy and, beside it, the visual (optional). */
function CtaCard(props: Props) {
  const visual = findMedia(props.context, props.section.content.visual);
  return (
    <Frame
      section={props.section}
      className={`cta cta--card${visual ? "" : " cta--no-visual"}`}
    >
      <div className="section-container">
        <div className="cta__card">
          <CtaCopy {...props} />
          {visual ? (
            <Visual
              item={visual}
              context={props.context}
              className="cta__visual"
            />
          ) : null}
        </div>
      </div>
    </Frame>
  );
}

export const ctaVariants: VariantMap<"cta"> = {
  banner: CtaBanner,
  card: CtaCard,
};

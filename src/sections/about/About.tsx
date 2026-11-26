import { findMedia } from "../context";
import { Frame } from "../shared/Frame";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

function Copy({ section }: Pick<SectionProps<"about">, "section">) {
  return (
    <div className="about__copy section-stack">
      <h2 id={headingId(section.id)} className="section-heading">
        {section.content.heading}
      </h2>
      {paragraphs(section.content.body).map((text, i) => (
        <p key={i} className="section-text">
          {text}
        </p>
      ))}
    </div>
  );
}

/** Text only. The section's `visual`, if any, is not shown in this variant. */
function AboutText({ section }: SectionProps<"about">) {
  return (
    <Frame section={section} className="about about--text">
      <div className="section-container">
        <Copy section={section} />
      </div>
    </Frame>
  );
}

function AboutWithVisual(
  { section, context }: SectionProps<"about">,
  side: "left" | "right",
) {
  const visual = findMedia(context, section.content.visual);
  const copy = <Copy section={section} />;
  const picture = visual ? (
    <Visual item={visual} context={context} className="about__visual" />
  ) : null;
  return (
    <Frame
      section={section}
      className={`about${visual ? "" : " about--no-visual"}`}
    >
      <div className="section-container about__inner">
        {/* The visual comes first in reading order only when it sits on the left. */}
        {side === "left" ? picture : null}
        {copy}
        {side === "right" ? picture : null}
      </div>
    </Frame>
  );
}

const AboutImageLeft = (props: SectionProps<"about">) =>
  AboutWithVisual(props, "left");
const AboutImageRight = (props: SectionProps<"about">) =>
  AboutWithVisual(props, "right");

export const aboutVariants: VariantMap<"about"> = {
  text: AboutText,
  "image-left": AboutImageLeft,
  "image-right": AboutImageRight,
};

import { findImage, findMedia } from "../context";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"testimonials">;
type Item = Props["section"]["content"]["items"][number];

/**
 * One testimonial: a `figure` with the quote in a `blockquote` and the person
 * in the `figcaption`. The avatar is decoration (the name is beside it); a
 * video testimonial plays only on request, with controls.
 */
function Testimonial({
  item,
  context,
}: {
  item: Item;
  context: Props["context"];
}) {
  const avatar = findImage(context, item.avatar);
  const media = findMedia(context, item.video);
  const video = media?.kind === "video" ? media : undefined;
  return (
    <li className="testimonials__item">
      <figure className="testimonials__figure">
        {video ? (
          <Visual
            item={video}
            context={context}
            className="testimonials__video"
          />
        ) : null}
        <blockquote className="testimonials__quote">
          {paragraphs(item.quote).map((text, i) => (
            <p key={i} className="section-text">
              {text}
            </p>
          ))}
        </blockquote>
        <figcaption className="testimonials__person">
          {avatar ? (
            <Visual
              item={avatar}
              context={context}
              decorative
              className="testimonials__avatar"
            />
          ) : null}
          <span className="testimonials__who">
            <span className="testimonials__author">{item.author}</span>
            {item.role ? (
              <span className="section-text--muted">{item.role}</span>
            ) : null}
          </span>
        </figcaption>
      </figure>
    </li>
  );
}

function TestimonialsView(
  { section, context }: Props,
  layout: "grid" | "single",
) {
  const heading = section.content.heading;
  return (
    <Frame
      section={section}
      className={`testimonials testimonials--${layout}`}
      label={heading ? undefined : uiText.testimonials}
    >
      <div className="section-container testimonials__inner">
        {heading ? (
          <h2 id={headingId(section.id)} className="section-heading">
            {heading}
          </h2>
        ) : null}
        <ul className="testimonials__items" role="list">
          {section.content.items.map((item, i) => (
            <Testimonial key={i} item={item} context={context} />
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/** Grid: quotes as cards side by side. */
const TestimonialsGrid = (props: Props) => TestimonialsView(props, "grid");
/** Single: one large, centred quote per row. */
const TestimonialsSingle = (props: Props) => TestimonialsView(props, "single");

export const testimonialsVariants: VariantMap<"testimonials"> = {
  grid: TestimonialsGrid,
  single: TestimonialsSingle,
};

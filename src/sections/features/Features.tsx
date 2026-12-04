import { findImage } from "../context";
import { Frame } from "../shared/Frame";
import { headingId } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"features">;
type Item = Props["section"]["content"]["items"][number];

/** One feature: image (optional), title as `h3`, description. */
function Feature({ item, context }: { item: Item; context: Props["context"] }) {
  const image = findImage(context, item.image);
  return (
    <li className={`features__item${image ? "" : " features__item--no-image"}`}>
      {image ? (
        <Visual item={image} context={context} className="features__image" />
      ) : null}
      <div className="features__body section-stack">
        <h3 className="section-subheading">{item.title}</h3>
        <p className="section-text">{item.description}</p>
      </div>
    </li>
  );
}

function FeaturesView(
  { section, context }: Props,
  layout: "grid" | "alternating",
) {
  const c = section.content;
  return (
    <Frame section={section} className={`features features--${layout}`}>
      <div className="section-container features__inner">
        <div className="features__header section-stack">
          <h2 id={headingId(section.id)} className="section-heading">
            {c.heading}
          </h2>
          {c.intro ? (
            <p className="section-text section-text--lead section-text--muted">
              {c.intro}
            </p>
          ) : null}
        </div>
        <ul className="features__items" role="list">
          {c.items.map((item, i) => (
            <Feature key={i} item={item} context={context} />
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/** Grid: small cards side by side. */
const FeaturesGrid = (props: Props) => FeaturesView(props, "grid");
/** Alternating: one feature per row, the image on the left, then the right. */
const FeaturesAlternating = (props: Props) =>
  FeaturesView(props, "alternating");

export const featuresVariants: VariantMap<"features"> = {
  grid: FeaturesGrid,
  alternating: FeaturesAlternating,
};

import { findImage } from "../context";
import { LinkButton } from "../shared/Button";
import { Frame } from "../shared/Frame";
import { headingId } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

function Heading({ section }: Pick<SectionProps<"services">, "section">) {
  const c = section.content;
  return (
    <div className="services__header section-stack">
      <h2 id={headingId(section.id)} className="section-heading">
        {c.heading}
      </h2>
      {c.intro ? (
        <p className="section-text section-text--lead section-text--muted">
          {c.intro}
        </p>
      ) : null}
    </div>
  );
}

/** One service: image (optional), title as `h3`, description, button (optional). */
function Item({
  item,
  context,
}: {
  item: SectionProps<"services">["section"]["content"]["items"][number];
  context: SectionProps<"services">["context"];
}) {
  const image = findImage(context, item.image);
  return (
    <li className="services__item">
      {image ? (
        <Visual item={image} context={context} className="services__image" />
      ) : null}
      <div className="services__body section-stack">
        <h3 className="section-subheading">{item.title}</h3>
        <p className="section-text">{item.description}</p>
        {item.button ? (
          <div className="section-actions">
            <LinkButton
              button={item.button}
              context={context}
              look="secondary"
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ServicesView(
  { section, context }: SectionProps<"services">,
  layout: "grid" | "list",
) {
  return (
    <Frame section={section} className={`services services--${layout}`}>
      <div className="section-container services__inner">
        <Heading section={section} />
        <ul className="services__items" role="list">
          {section.content.items.map((item, i) => (
            <Item key={i} item={item} context={context} />
          ))}
        </ul>
      </div>
    </Frame>
  );
}

const ServicesGrid = (props: SectionProps<"services">) =>
  ServicesView(props, "grid");
const ServicesList = (props: SectionProps<"services">) =>
  ServicesView(props, "list");

export const servicesVariants: VariantMap<"services"> = {
  grid: ServicesGrid,
  list: ServicesList,
};

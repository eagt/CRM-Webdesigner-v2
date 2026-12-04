import { Frame } from "../shared/Frame";
import { headingId, paragraphs } from "../shared/text";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"faq">;

function Header({ section }: Pick<Props, "section">) {
  const c = section.content;
  return (
    <div className="faq__header section-stack">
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

const Answer = ({ text }: { text: string }) => (
  <div className="faq__answer section-stack">
    {paragraphs(text).map((p, i) => (
      <p key={i} className="section-text">
        {p}
      </p>
    ))}
  </div>
);

/** List: every question as an `h3` with its answer, all open. */
function FaqList({ section }: Props) {
  return (
    <Frame section={section} className="faq faq--list">
      <div className="section-container faq__inner">
        <Header section={section} />
        <ul className="faq__items" role="list">
          {section.content.items.map((item, i) => (
            <li key={i} className="faq__item section-stack">
              <h3 className="section-subheading">{item.question}</h3>
              <Answer text={item.answer} />
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/**
 * Accordion: `details` and `summary`, so it opens by mouse, Enter or Space
 * and screen readers announce it as expanded or collapsed, with no script
 * (it works the same in the exported site).
 */
function FaqAccordion({ section }: Props) {
  return (
    <Frame section={section} className="faq faq--accordion">
      <div className="section-container faq__inner">
        <Header section={section} />
        <div className="faq__items">
          {section.content.items.map((item, i) => (
            <details key={i} className="faq__item">
              <summary className="faq__question">{item.question}</summary>
              <Answer text={item.answer} />
            </details>
          ))}
        </div>
      </div>
    </Frame>
  );
}

export const faqVariants: VariantMap<"faq"> = {
  list: FaqList,
  accordion: FaqAccordion,
};

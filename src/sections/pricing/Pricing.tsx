import { LinkButton } from "../shared/Button";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId } from "../shared/text";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"pricing">;
type Plan = Props["section"]["content"]["plans"][number];

function Header({ section }: Pick<Props, "section">) {
  const c = section.content;
  return (
    <div className="pricing__header section-stack">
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

const Note = ({ section }: Pick<Props, "section">) =>
  section.content.note ? (
    <p className="pricing__note section-text section-text--muted">
      {section.content.note}
    </p>
  ) : null;

/** The recommended plan says so in words, so colour is never the only sign. */
const Badge = () => (
  <span className="pricing__badge">{uiText.recommended}</span>
);

const Price = ({ plan }: { plan: Plan }) => (
  <p className="pricing__price">
    <span className="pricing__amount">{plan.price}</span>
    {plan.period ? (
      <span className="pricing__period section-text--muted">{plan.period}</span>
    ) : null}
  </p>
);

const Features = ({ plan }: { plan: Plan }) =>
  plan.features.length > 0 ? (
    <ul className="pricing__features">
      {plan.features.map((feature, i) => (
        <li key={i}>{feature}</li>
      ))}
    </ul>
  ) : null;

/**
 * Cards: one card per plan, on the page background (a primary button may be
 * an outline in the primary colour, which needs the page background). The
 * recommended plan has a primary border, the word "Recommended" and the
 * primary button; the others an outline button.
 */
function PricingCards({ section, context }: Props) {
  return (
    <Frame section={section} className="pricing pricing--cards">
      <div className="section-container pricing__inner">
        <Header section={section} />
        <ul className="pricing__plans" role="list">
          {section.content.plans.map((plan, i) => (
            <li
              key={i}
              className={`pricing__plan${plan.highlighted ? " pricing__plan--highlighted" : ""}`}
            >
              {plan.highlighted ? <Badge /> : null}
              <h3 className="section-subheading">{plan.name}</h3>
              <Price plan={plan} />
              {plan.description ? (
                <p className="section-text">{plan.description}</p>
              ) : null}
              <Features plan={plan} />
              {plan.button ? (
                <div className="section-actions pricing__action">
                  <LinkButton
                    button={plan.button}
                    context={context}
                    look={plan.highlighted ? "primary" : "secondary"}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        <Note section={section} />
      </div>
    </Frame>
  );
}

/** A cell's column name, shown only in the stacked layout of a phone. */
const Label = ({ text }: { text: string }) => (
  <span className="pricing__label">{text}</span>
);

/**
 * Table: one row per plan, named by the plan (a row header), so a screen
 * reader reads "Weekly, Price, £12 per week". The button column is there only
 * when a plan has a button. Below 768px each row is stacked and each cell
 * shows its column's name (`pricing__label`), because four columns do not fit
 * a phone; the roles are explicit, so the CSS `display` change cannot drop the
 * table semantics.
 */
function PricingTable({ section, context }: Props) {
  const plans = section.content.plans;
  const withButtons = plans.some((plan) => plan.button);
  return (
    <Frame section={section} className="pricing pricing--table">
      <div className="section-container pricing__inner">
        <Header section={section} />
        <table className="pricing__table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {uiText.pricingPlan}
              </th>
              <th scope="col" role="columnheader">
                {uiText.pricingPrice}
              </th>
              <th scope="col" role="columnheader">
                {uiText.pricingIncluded}
              </th>
              {withButtons ? (
                <th scope="col" role="columnheader">
                  {uiText.pricingChoose}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {plans.map((plan, i) => (
              <tr
                key={i}
                role="row"
                className={
                  plan.highlighted ? "pricing__row--highlighted" : undefined
                }
              >
                <th scope="row" role="rowheader">
                  <strong className="pricing__name">{plan.name}</strong>
                  {plan.highlighted ? <Badge /> : null}
                  {plan.description ? (
                    <span className="pricing__description section-text--muted">
                      {plan.description}
                    </span>
                  ) : null}
                </th>
                <td role="cell">
                  <Label text={uiText.pricingPrice} />
                  <Price plan={plan} />
                </td>
                <td role="cell">
                  {plan.features.length > 0 ? (
                    <Label text={uiText.pricingIncluded} />
                  ) : null}
                  <Features plan={plan} />
                </td>
                {withButtons ? (
                  <td role="cell">
                    {plan.button ? <Label text={uiText.pricingChoose} /> : null}
                    {plan.button ? (
                      <LinkButton
                        button={plan.button}
                        context={context}
                        look={plan.highlighted ? "primary" : "secondary"}
                      />
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        <Note section={section} />
      </div>
    </Frame>
  );
}

export const pricingVariants: VariantMap<"pricing"> = {
  cards: PricingCards,
  table: PricingTable,
};

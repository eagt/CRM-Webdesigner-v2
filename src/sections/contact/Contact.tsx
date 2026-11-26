import { Frame } from "../shared/Frame";
import { headingId, lines, telHref } from "../shared/text";
import { uiText } from "../shared/strings";
import type { SectionProps, VariantMap } from "../types";
import { ContactForm } from "./ContactForm";

function Intro({ section }: Pick<SectionProps<"contact">, "section">) {
  const c = section.content;
  return (
    <div className="contact__intro section-stack">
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

/** Email, phone, address and opening hours: whichever the content has. */
function Details({ section }: Pick<SectionProps<"contact">, "section">) {
  const { email, phone, address, hours } = section.content;
  if (!email && !phone && !address && !hours?.length) return null;
  return (
    <div className="contact__details section-stack">
      {email || phone || address ? (
        <dl className="contact__list">
          {email ? (
            <div className="contact__item">
              <dt>{uiText.email}</dt>
              <dd>
                <a className="section-link" href={`mailto:${email}`}>
                  {email}
                </a>
              </dd>
            </div>
          ) : null}
          {phone ? (
            <div className="contact__item">
              <dt>{uiText.phone}</dt>
              <dd>
                <a className="section-link" href={telHref(phone)}>
                  {phone}
                </a>
              </dd>
            </div>
          ) : null}
          {address ? (
            <div className="contact__item">
              <dt>{uiText.address}</dt>
              <dd>
                <address className="contact__address">
                  {lines(address).map((line, i) => (
                    <span key={i} className="contact__line">
                      {line}
                    </span>
                  ))}
                </address>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {hours?.length ? (
        <div className="contact__hours">
          <h3 className="section-subheading">{uiText.hours}</h3>
          <dl className="contact__list">
            {hours.map((row, i) => (
              <div key={i} className="contact__item contact__item--row">
                <dt>{row.days}</dt>
                <dd>{row.time}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  );
}

function ContactView(
  { section, context }: SectionProps<"contact">,
  layout: "split" | "stacked",
) {
  const form = context.forms.find((f) => f.id === section.content.formId);
  const details = <Details section={section} />;
  return (
    <Frame
      section={section}
      className={`contact contact--${layout}${form ? "" : " contact--no-form"}`}
    >
      <div className="section-container contact__inner">
        <Intro section={section} />
        {details}
        {form ? (
          <ContactForm
            form={form}
            idPrefix={section.id}
            labelledBy={headingId(section.id)}
          />
        ) : null}
      </div>
    </Frame>
  );
}

const ContactSplit = (props: SectionProps<"contact">) =>
  ContactView(props, "split");
const ContactStacked = (props: SectionProps<"contact">) =>
  ContactView(props, "stacked");

export const contactVariants: VariantMap<"contact"> = {
  split: ContactSplit,
  stacked: ContactStacked,
};

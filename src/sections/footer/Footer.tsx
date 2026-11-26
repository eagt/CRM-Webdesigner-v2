import { findImage } from "../context";
import { uiText } from "../shared/strings";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

/**
 * The site footer: the page's `contentinfo` landmark. It has no heading of
 * its own, so it is a `<footer>` and not a labelled `<section>`.
 */
function FooterView(
  { section, context }: SectionProps<"footer">,
  layout: "simple" | "columns",
) {
  const c = section.content;
  const logo = findImage(context, c.logo);
  const links = context.footerLinks;
  return (
    <footer
      id={section.anchorId}
      className={`footer footer--${layout} section-base`}
    >
      <div className="section-container footer__inner">
        {logo || c.tagline ? (
          <div className="footer__brand">
            {logo ? (
              <Visual item={logo} context={context} className="footer__logo" />
            ) : null}
            {c.tagline ? (
              <p className="section-text footer__tagline">{c.tagline}</p>
            ) : null}
          </div>
        ) : null}
        {links.length > 0 ? (
          <nav aria-label={uiText.footerNav}>
            <ul className="footer__links" role="list">
              {links.map((link, i) => (
                <li key={i}>
                  <a
                    className="section-link"
                    href={context.hrefOf(link.target)}
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <p className="section-text section-text--muted footer__copyright">
          {c.copyright}
        </p>
      </div>
    </footer>
  );
}

const FooterSimple = (props: SectionProps<"footer">) =>
  FooterView(props, "simple");
const FooterColumns = (props: SectionProps<"footer">) =>
  FooterView(props, "columns");

export const footerVariants: VariantMap<"footer"> = {
  simple: FooterSimple,
  columns: FooterColumns,
};

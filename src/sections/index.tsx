import type { Section } from "@/spec";
import { aboutVariants } from "./about/About";
import { blogVariants } from "./blog/Blog";
import { contactVariants } from "./contact/Contact";
import { ctaVariants } from "./cta/Cta";
import { customVariants } from "./custom/Custom";
import { faqVariants } from "./faq/Faq";
import { featuresVariants } from "./features/Features";
import { footerVariants } from "./footer/Footer";
import { galleryVariants } from "./gallery/Gallery";
import { heroVariants } from "./hero/Hero";
import { pricingVariants } from "./pricing/Pricing";
import { servicesVariants } from "./services/Services";
import { teamVariants } from "./team/Team";
import { testimonialsVariants } from "./testimonials/Testimonials";
import type { SectionContext } from "./types";

export { indexMedia } from "./context";
export { BlogPostView } from "./blog/Blog";
export type {
  BlogContext,
  BlogEntry,
  BlogPagination,
  ButtonContent,
  LinkTarget,
  MediaIndex,
  SectionContext,
  SectionProps,
  VariantMap,
} from "./types";
export { aboutVariants, contactVariants, footerVariants, heroVariants };
export {
  blogVariants,
  ctaVariants,
  customVariants,
  faqVariants,
  featuresVariants,
  galleryVariants,
  pricingVariants,
  servicesVariants,
  teamVariants,
  testimonialsVariants,
};

/**
 * Section types that have a component. Since P8.4a (the blog's post list)
 * that is every type of the spec; the list and `isImplemented` stay so a type
 * added to the spec later is left out until it has a design.
 */
export const implementedSectionTypes = [
  "hero",
  "about",
  "services",
  "features",
  "testimonials",
  "faq",
  "pricing",
  "team",
  "gallery",
  "contact",
  "cta",
  "custom",
  "blogPost",
  "footer",
] as const satisfies readonly Section["type"][];

export function isImplemented(type: Section["type"]): boolean {
  return (implementedSectionTypes as readonly string[]).includes(type);
}

/**
 * The stylesheets the section components need, as paths relative to this
 * folder, in the order they must load (the shared rules first). The components
 * import no CSS themselves, because the renderer (P2.8) decides how a stylesheet
 * reaches a page, and the export (P9) has no bundler. They are plain static CSS
 * that uses only the design-token custom properties.
 */
export const sectionStylesheets = [
  "shared/shared.css",
  "hero/hero.css",
  "about/about.css",
  "services/services.css",
  "features/features.css",
  "testimonials/testimonials.css",
  "faq/faq.css",
  "pricing/pricing.css",
  "team/team.css",
  "gallery/gallery.css",
  "contact/contact.css",
  "cta/cta.css",
  "custom/custom.css",
  "blog/blog.css",
  "footer/footer.css",
] as const;

/**
 * One section: picks the component for its `type` and `variant`. Renders
 * nothing for a type without a component. Does not look at `section.visible`;
 * the renderer decides what to do with hidden sections.
 */
export function SectionView({
  section,
  context,
}: {
  section: Section;
  context: SectionContext;
}) {
  switch (section.type) {
    case "hero": {
      const Variant = heroVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "about": {
      const Variant = aboutVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "services": {
      const Variant = servicesVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "features": {
      const Variant = featuresVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "testimonials": {
      const Variant = testimonialsVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "faq": {
      const Variant = faqVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "pricing": {
      const Variant = pricingVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "team": {
      const Variant = teamVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "gallery": {
      const Variant = galleryVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "cta": {
      const Variant = ctaVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "contact": {
      const Variant = contactVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "custom": {
      const Variant = customVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "blogPost": {
      const Variant = blogVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    case "footer": {
      const Variant = footerVariants[section.variant];
      return <Variant section={section} context={context} />;
    }
    default:
      return null;
  }
}

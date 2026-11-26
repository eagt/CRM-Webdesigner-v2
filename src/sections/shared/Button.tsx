import type { ButtonContent, SectionContext } from "../types";

interface LinkButtonProps {
  button: ButtonContent;
  context: SectionContext;
  /** `primary` uses the site's button style; `secondary` is an outline. */
  look?: "primary" | "secondary";
}

/** A button from the content. It is a link, because it goes somewhere. */
export function LinkButton({
  button,
  context,
  look = "primary",
}: LinkButtonProps) {
  return (
    <a
      className={`section-button section-button--${look}`}
      href={context.hrefOf(button.target)}
    >
      {button.label}
    </a>
  );
}

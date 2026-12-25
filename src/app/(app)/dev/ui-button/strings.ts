/** The text on the Button preview (`/dev/ui-button`). Button labels are in Title Case. */
export const UI = {
  title: "Button Preview",
  intro:
    "The shadcn Button from src/components/ui, in every variant and size. A development aid for the screenshot and end-to-end tests.",
  variantsHeading: "Variants",
  sizesHeading: "Sizes",
  statesHeading: "States",
  variantLabel: "Button",
  sizeLabel: "Size",
  disabled: "Disabled Button",
  countButton: "Count Clicks",
  clicked: (count: number) =>
    `Clicked ${count} ${count === 1 ? "time" : "times"}`,
  /** The accessible name of an icon-only button. */
  addIcon: "Add",
} as const;

/**
 * Words the sections add around the site's own content (labels, status
 * messages). In one place so a later task can translate them by
 * `meta.language`; today they are English.
 */
export const uiText = {
  requiredNote: "Fields marked * are required.",
  required: "required",
  choose: "Choose an option",
  send: "Send message",
  sending: "Sending…",
  sendError:
    "Sorry, the message could not be sent. Check your connection and try again.",
  invalidEmail: "Enter a valid email address.",
  fieldRequired: (label: string) => `${label} is required.`,
  email: "Email",
  phone: "Phone",
  address: "Address",
  hours: "Opening hours",
  footerNav: "Footer",
  testimonials: "Testimonials",
  gallery: "Gallery",
  /** The name of a custom section with no heading block (P8.3). */
  custom: "More information",
  recommended: "Recommended",
  pricingPlan: "Plan",
  pricingPrice: "Price",
  pricingIncluded: "What is included",
  pricingChoose: "Choose",
  videoFallback: "Your browser cannot play this video.",
  /** The name of a post list with no heading (P8.4a). */
  blog: "Blog",
  noPosts: "No posts yet.",
  byAuthor: (author: string) => `By ${author}`,
  /** Before a post's category, which links to its page (P8.8). */
  inCategory: "In",
  /** The heading of a category's list page (P8.8). */
  categoryHeading: (category: string) => `Posts in ${category}`,
  tags: "Tags",
  allPosts: "All posts",
  /** The menu of the post list's pages (P8.4b), named after the list. */
  blogPages: (heading: string | undefined) =>
    heading ? `Pages of ${heading}` : "Pages of the blog",
  pageNumber: (n: number) => `Page ${n}`,
  newerPosts: "Newer posts",
  olderPosts: "Older posts",
} as const;

/**
 * A page added by hand in the editor (X.13), such as a privacy notice. It is
 * known by its id, so no key is added to the spec. A rewrite of the site (Write
 * Again, Import Again) keeps such a page whole: its text is the client's.
 */
export const ADDED_PAGE_ID_PREFIX = "page_added_";

export const isAddedPage = (page: { id: string }): boolean =>
  page.id.startsWith(ADDED_PAGE_ID_PREFIX);

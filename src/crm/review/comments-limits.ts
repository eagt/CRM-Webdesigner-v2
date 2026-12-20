export const MAX_COMMENT_LENGTH = 4000;
/** The words a comment can quote (X.25 Part B); the database checks the same. */
export const MAX_QUOTE_LENGTH = 300;
/**
 * The place a comment has when it is about the site's header (its name, logo
 * and menu). The header is on every page, so it is not one of a page's
 * sections: it has this one id, and no page. Fits the database's section id check.
 */
export const SITE_HEADER_ID = "site-header";

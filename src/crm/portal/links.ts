/** The address of a company screen, with the choices that are kept in it. */
export function companyHref(
  companyId: string,
  choice: { site?: string; version?: number; page?: string } = {},
): string {
  const query = new URLSearchParams();
  if (choice.site) query.set("site", choice.site);
  if (choice.version !== undefined)
    query.set("version", String(choice.version));
  if (choice.page) query.set("page", choice.page);
  const text = query.toString();
  return `/companies/${encodeURIComponent(companyId)}${text ? `?${text}` : ""}`;
}

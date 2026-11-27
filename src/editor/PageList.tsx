import { UI } from "./strings";
import type { PageEntry } from "./outline";
import styles from "./editor.module.css";

export interface PageListProps {
  pages: readonly PageEntry[];
  selectedPageId: string;
  onSelect: (pageId: string) => void;
}

/**
 * The pages of the site, in order, as a list of buttons. The selected page is
 * `aria-current="page"` (text and a marker, never colour alone). A button, not
 * a link: choosing a page changes what the editor shows, not the address.
 */
export function PageList({ pages, selectedPageId, onSelect }: PageListProps) {
  if (pages.length === 0) return <p className={styles.empty}>{UI.noPages}</p>;
  return (
    // role="list": Safari drops the list semantics of a list with no markers.
    <ul className={styles.list} role="list">
      {pages.map((page) => {
        const current = page.id === selectedPageId;
        return (
          <li key={page.id}>
            <button
              type="button"
              className={styles.item}
              aria-current={current ? "page" : undefined}
              onClick={() => onSelect(page.id)}
            >
              <span className={styles.itemTitle}>{page.title}</span>
              <span className={styles.itemMeta}>
                {page.slug === "" ? UI.homePath : page.path}
                {" · "}
                {UI.sectionCount(page.sectionCount)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

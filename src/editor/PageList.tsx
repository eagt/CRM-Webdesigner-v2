import { Button } from "@/components/ui/button";
import { UI } from "./strings";
import { HELP } from "./editor-ui";
import type { PageEntry } from "./outline";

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
  if (pages.length === 0) return <p className={HELP}>{UI.noPages}</p>;
  return (
    // role="list": Safari drops the list semantics of a list with no markers.
    <ul
      className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0"
      role="list"
    >
      {pages.map((page) => {
        const current = page.id === selectedPageId;
        return (
          <li key={page.id}>
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-9 w-full flex-col items-start justify-start gap-1 whitespace-normal rounded-xl px-3 py-2 text-start aria-[current=page]:bg-muted aria-[current=page]:inset-ring-2 aria-[current=page]:inset-ring-primary"
              aria-current={current ? "page" : undefined}
              onClick={() => onSelect(page.id)}
            >
              <span className="font-bold [overflow-wrap:anywhere]">
                {page.title}
              </span>
              <span
                data-meta
                className="text-sm font-normal text-muted-foreground [overflow-wrap:anywhere]"
              >
                {page.slug === "" ? UI.homePath : page.path}
                {" · "}
                {UI.sectionCount(page.sectionCount)}
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

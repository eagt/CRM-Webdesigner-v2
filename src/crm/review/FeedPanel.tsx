"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "../PageFrame";
import type { FeedItem } from "./feed";
import { CardHead } from "./CardHead";
import { REVIEW, ROLE_LABEL } from "./strings";
import { BODY, CARD_LIST, HINT, PANEL, ReviewCard } from "./review-ui";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What happened on the company, newest first (P6.6). Read only. */
export function FeedPanel({
  items,
  viewerId,
}: {
  items: FeedItem[];
  viewerId: string;
}) {
  const T = REVIEW.feed;
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="feed-h" className={PANEL}>
      <SectionTitle id="feed-h">{T.heading}</SectionTitle>
      <p className={HINT}>{T.intro}</p>
      <div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={open}
          aria-controls="feed-list"
          onClick={() => setOpen((o) => !o)}
        >
          {T.show}
        </Button>
      </div>
      {!open ? null : items.length === 0 ? (
        <p className={HINT}>{T.none}</p>
      ) : (
        <ol id="feed-list" className={CARD_LIST}>
          {items.map((item) => {
            const role = item.actorRole
              ? ROLE_LABEL[item.actorRole]
              : "Someone";
            const who =
              item.actorId === viewerId ? `${role} (${REVIEW.you})` : role;
            return (
              <ReviewCard key={item.key}>
                <CardHead
                  createdAt={item.createdAt}
                  version={item.version}
                  label={capital(T.kind[item.kind])}
                  who={who}
                />
                {item.text ? <p className={BODY}>{item.text}</p> : null}
              </ReviewCard>
            );
          })}
        </ol>
      )}
    </section>
  );
}

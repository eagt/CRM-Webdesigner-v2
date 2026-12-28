-- P11.6: the email a client gets when the team does not approve a text change.
--
-- Additive: the list of allowed kinds in `email_outbox` gains one value,
-- `text_edit_rejected`. Rows that exist keep passing; the running code only
-- writes the old four kinds until the new code is deployed, so the site works
-- before and after this migration.

alter table public.email_outbox
  drop constraint email_outbox_kind_valid;

alter table public.email_outbox
  add constraint email_outbox_kind_valid check (kind in (
    'review_requested', 'comment_added', 'review_approved',
    'changes_requested', 'text_edit_rejected'
  ));

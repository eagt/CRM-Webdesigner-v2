"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  AddOutcome,
  CheckOutcome,
  DomainView,
  ListOutcome,
  RemoveOutcome,
} from "@/crm/domains/domains";
import type { DnsRecord } from "@/crm/domains/host";
import {
  BUTTONS,
  HELP,
  NOTICE,
  NOTICE_LIST,
  STATUS,
  UNAVAILABLE,
  WARNING,
} from "./editor-ui";
import { UI } from "./strings";

const D = UI.domains;

/** What the panel needs from its host (server actions in the app, fakes in tests). Every function returns an outcome and never throws. */
export interface DomainsHost {
  list(): Promise<ListOutcome>;
  add(host: string): Promise<AddOutcome>;
  check(domainId: string): Promise<CheckOutcome>;
  remove(domainId: string): Promise<RemoveOutcome>;
}

export interface DomainsPanelProps {
  host: DomainsHost;
  /** May this person manage domains (the right the server checks)? */
  canManage: boolean;
}

type Message = string | null;

function addProblem(outcome: Extract<AddOutcome, { ok: false }>): string {
  switch (outcome.reason) {
    case "invalid":
      return outcome.problem === "reserved"
        ? D.problems.reserved
        : outcome.problem === "own"
          ? D.problems.own
          : D.problems.invalid;
    case "exists":
      return D.problems.exists;
    case "taken":
      return D.problems.taken;
    case "limit":
      return D.problems.limit;
    case "not-allowed":
      return D.problems.notAllowed;
    default:
      return D.problems.failed;
  }
}

function noticeText(notice: Extract<CheckOutcome, { ok: true }>["notice"]) {
  switch (notice) {
    case "no-record":
      return D.notices.noRecord;
    case "hosting-taken":
      return D.notices.hostingTaken;
    case "hosting-unavailable":
      return D.notices.hostingUnavailable;
    default:
      return null;
  }
}

/** A DNS record as a small list: type, name, value. Values wrap, so a long one never widens the panel. */
function DnsRecordView({ record }: { record: DnsRecord }) {
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
      <dt className="font-bold">{D.record.type}</dt>
      <dd className="m-0">{record.type}</dd>
      <dt className="font-bold">{D.record.name}</dt>
      <dd className="m-0 [overflow-wrap:anywhere]">{record.name}</dd>
      <dt className="font-bold">{D.record.value}</dt>
      <dd className="m-0 [overflow-wrap:anywhere]">{record.value}</dd>
    </dl>
  );
}

/**
 * Custom domains (P11.3). A labelled group: the domains of the site, each with
 * its state in words and the next step (the TXT record that proves ownership,
 * then the record that points the name at us), and a form to add one. State is
 * never told by colour alone. Nothing here decides anything: the server checks
 * the right, the record and the hosting, and this panel shows what it says.
 */
export function DomainsPanel({ host, canManage }: DomainsPanelProps) {
  const headingId = useId();
  const inputId = useId();
  const helpId = useId();
  const [domains, setDomains] = useState<DomainView[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  /** The domain a check result belongs to: shown inside it, above its buttons. */
  const [messageFor, setMessageFor] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    if (!canManage) return;
    let live = true;
    void host.list().then((outcome) => {
      if (!live) return;
      if (outcome.ok) {
        setDomains(outcome.domains);
        // A name already in the list is not "typed" any more, whatever the add answer was.
        const listed = new Set(
          outcome.domains.map((d) => d.host.toLowerCase()),
        );
        setTyped((now) => (listed.has(now.trim().toLowerCase()) ? "" : now));
      } else setListFailed(true);
    });
    return () => {
      live = false;
    };
  }, [host, canManage]);

  const replace = (domain: DomainView) =>
    setDomains((now) =>
      (now ?? []).map((d) => (d.id === domain.id ? domain : d)),
    );

  const add = async () => {
    const value = typed.trim();
    if (!value || busy) return;
    setBusy(true);
    setMessage(null);
    setMessageFor(null);
    const outcome = await host.add(value);
    setBusy(false);
    if (outcome.ok) {
      setDomains((now) => [...(now ?? []), outcome.domain]);
      setTyped("");
    } else {
      setMessage(addProblem(outcome));
      // "Exists" means the domain is already in the list: nothing left to fix.
      if (outcome.reason === "exists") setTyped("");
    }
  };

  const check = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setMessageFor(id);
    const outcome = await host.check(id);
    setBusy(false);
    if (!outcome.ok) {
      setMessage(
        outcome.reason === "taken"
          ? D.problems.takenAtCheck
          : outcome.reason === "not-allowed"
            ? D.problems.notAllowed
            : D.problems.failed,
      );
      return;
    }
    replace(outcome.domain);
    setMessage(noticeText(outcome.notice));
  };

  const remove = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setMessageFor(null);
    const outcome = await host.remove(id);
    setBusy(false);
    setRemoving(null);
    if (outcome.ok) {
      setDomains((now) => (now ?? []).filter((d) => d.id !== id));
    } else {
      setMessage(
        outcome.reason === "not-allowed"
          ? D.problems.notAllowed
          : D.problems.removeFailed,
      );
    }
  };

  const press = (action: () => void) => () => {
    if (!busy) action();
  };

  return (
    <Card
      size="sm"
      role="group"
      aria-labelledby={headingId}
      className={cn(NOTICE)}
    >
      <p id={headingId} className={STATUS}>
        {D.heading}
      </p>
      {!canManage ? (
        <p className={HELP}>{D.noRight}</p>
      ) : (
        <>
          <p className={HELP}>{D.intro}</p>
          {listFailed ? (
            <p className="m-0">{D.problems.listFailed}</p>
          ) : domains === null ? (
            <p className={HELP}>{D.loading}</p>
          ) : domains.length === 0 ? (
            <p className={HELP}>{D.none}</p>
          ) : (
            <ul className="m-0 grid list-none gap-3 p-0">
              {domains.map((domain) => (
                <li
                  key={domain.id}
                  aria-label={domain.host}
                  className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0"
                >
                  <p className="m-0 font-bold [overflow-wrap:anywhere]">
                    {domain.host}
                  </p>
                  <p className="m-0">{D.state[domain.state]}</p>
                  <p className={HELP}>{D.ssl[domain.ssl]}</p>
                  {domain.verification ? (
                    <>
                      <p className="m-0">{D.step1}</p>
                      <DnsRecordView record={domain.verification} />
                    </>
                  ) : null}
                  {domain.state === "verified" && domain.pointing.length > 0 ? (
                    <>
                      <p className="m-0">{D.step2}</p>
                      <ul className={NOTICE_LIST}>
                        {domain.pointing.map((record) => (
                          <li key={`${record.type}-${record.value}`}>
                            <DnsRecordView record={record} />
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {domain.state === "verified" &&
                  domain.hosting === "not-connected" ? (
                    <p className="m-0">{D.hostingOff}</p>
                  ) : null}
                  {removing === domain.id ? (
                    <>
                      <p className="m-0">{D.removeAsk(domain.host)}</p>
                      <div className={BUTTONS}>
                        <Button
                          type="button"
                          variant="destructive"
                          className={UNAVAILABLE}
                          aria-disabled={busy}
                          onClick={press(() => void remove(domain.id))}
                        >
                          {D.removeConfirm}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setRemoving(null)}
                        >
                          {D.keep}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      {message && messageFor === domain.id ? (
                        <p role="status" className={WARNING}>
                          {message}
                        </p>
                      ) : null}
                      <div className={BUTTONS}>
                        {domain.state === "live" ? null : (
                          <Button
                            type="button"
                            className={UNAVAILABLE}
                            aria-disabled={busy}
                            onClick={press(() => void check(domain.id))}
                          >
                            {D.check}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setRemoving(domain.id)}
                        >
                          {D.remove}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          <Field>
            <FieldLabel htmlFor={inputId}>{D.addLabel}</FieldLabel>
            <Input
              id={inputId}
              type="text"
              value={typed}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={helpId}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void add();
                }
              }}
            />
            <p id={helpId} className={HELP}>
              {D.addHelp}
            </p>
          </Field>
          <div className={BUTTONS}>
            <Button
              type="button"
              className={UNAVAILABLE}
              aria-disabled={busy}
              onClick={press(() => void add())}
            >
              {D.add}
            </Button>
          </div>
          <p className={HELP}>{D.emailWarning}</p>
          {message && messageFor === null ? (
            <p role="status" className="m-0">
              {message}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

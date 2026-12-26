import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Person } from "./admin";
import { ROLE_OPTIONS } from "./roles";
import { adminStrings } from "./strings";

const t = adminStrings.people;

const ROLE_LABEL = Object.fromEntries(
  ROLE_OPTIONS.map((o) => [o.value, o.label]),
) as Record<string, string>;

/** Long addresses break inside the cell instead of widening the table (320px). */
const WRAP = "whitespace-normal [overflow-wrap:anywhere]";

/**
 * Everyone in the organisation, with a link to manage each person (P5.6).
 * Drawn with the shadcn Table; each link is a Button that is a real link, named
 * for the person so a list of links is not a list of "Manage" (UI4.3).
 */
export function PeopleTable({ people }: { people: Person[] }) {
  return (
    <Table>
      <TableCaption className="mt-0 mb-3 caption-top text-left">
        {t.caption}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t.email}</TableHead>
          <TableHead scope="col">{t.role}</TableHead>
          <TableHead scope="col">{t.access}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {people.map((person) => {
          const name = person.email ?? t.noEmail;
          return (
            <TableRow key={person.userId}>
              <TableHead scope="row" className={`h-auto py-3 ${WRAP}`}>
                {name}
              </TableHead>
              <TableCell className="whitespace-normal">
                {ROLE_LABEL[person.role]}
              </TableCell>
              <TableCell>
                <Button
                  variant="outline"
                  size="sm"
                  render={
                    <Link
                      href={`/admin/people/${person.userId}`}
                      aria-label={t.manageLabel(name)}
                    />
                  }
                >
                  {t.manage}
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

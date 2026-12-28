import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TEXT_EDITS } from "./strings";
import type { TextEdit } from "./text-edits";

const WRAP = "whitespace-normal [overflow-wrap:anywhere]";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${dateFormat.format(date)} UTC`;
}

/** The changes a client has sent and where each stands (P11.5), with the team's note on a rejection (P11.6). */
export function TextEditsHistory({
  edits,
}: {
  edits: readonly (TextEdit & { where: string })[];
}) {
  if (edits.length === 0) {
    return <p className="m-0 text-muted-foreground">{TEXT_EDITS.noChanges}</p>;
  }
  return (
    <Table>
      <TableCaption className="sr-only">
        {TEXT_EDITS.historyHeading}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{TEXT_EDITS.columns.text}</TableHead>
          <TableHead>{TEXT_EDITS.columns.was}</TableHead>
          <TableHead>{TEXT_EDITS.columns.now}</TableHead>
          <TableHead>{TEXT_EDITS.columns.status}</TableHead>
          <TableHead>{TEXT_EDITS.columns.sent}</TableHead>
          <TableHead>{TEXT_EDITS.columns.note}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {edits.map((edit) => (
          <TableRow key={edit.id}>
            <TableCell className={WRAP}>{edit.where}</TableCell>
            <TableCell className={WRAP}>{edit.before}</TableCell>
            <TableCell className={WRAP}>{edit.after}</TableCell>
            <TableCell>{TEXT_EDITS.status[edit.status]}</TableCell>
            <TableCell>{when(edit.createdAt)}</TableCell>
            <TableCell className={WRAP}>{edit.decisionNote ?? ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

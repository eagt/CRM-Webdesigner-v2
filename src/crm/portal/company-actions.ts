"use server";

import { revalidatePath } from "next/cache";
import { manageCompany } from "./company-management";
import { resolveViewer } from "./viewer";

export async function companyAction(input: {
  operation: "create" | "rename" | "delete" | "restore";
  companyId?: string;
  name?: string;
  previousName?: string;
}) {
  const result = await manageCompany(await resolveViewer(), input);
  if (result.ok) revalidatePath("/companies");
  return result;
}

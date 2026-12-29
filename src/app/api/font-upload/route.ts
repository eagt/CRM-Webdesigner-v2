import { after } from "next/server";
import { reportError } from "@/monitoring";
import { sweepOrphanedFonts } from "@/crm/font-cleanup";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { uploadFontFor } from "@/crm/font-upload";
import { sameOrigin } from "@/crm/export/same-origin";
import { MAX_UPLOADED_FONT_BYTES } from "@/spec/uploaded-font";

/** A bounded body avoids buffering an unbounded upload on the server. */
async function boundedBody(
  request: Request,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_UPLOADED_FONT_BYTES + 65536) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function POST(request: Request): Promise<Response> {
  if (
    !sameOrigin({
      origin: request.headers.get("origin") ?? undefined,
      host: request.headers.get("host") ?? undefined,
    })
  )
    return new Response(null, { status: 403 });
  const actor = await resolveGenerationActor();
  if (!actor) return new Response(null, { status: 401 });
  try {
    const body = await boundedBody(request);
    if (!body) return new Response(null, { status: 413 });
    const form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      body,
    }).formData();
    const file = form.get("file");
    const siteId = form.get("siteId");
    const licenceNote = form.get("licenceNote");
    const env: Record<string, string | undefined> = process.env;
    const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
    if (
      !(file instanceof File) ||
      typeof siteId !== "string" ||
      typeof licenceNote !== "string" ||
      !apiUrl
    )
      return new Response(null, { status: 400 });
    const result = await uploadFontFor(
      actor,
      {
        siteId,
        bytes: new Uint8Array(await file.arrayBuffer()),
        licenceNote,
        licenceConfirmed: form.get("licenceConfirmed") === "true",
      },
      apiUrl,
    );
    if (!result.ok) return new Response(null, { status: 400 });
    // X.20: tidy this organisation's unused old font files, after the answer.
    after(async () => {
      try {
        await sweepOrphanedFonts(actor.db, actor.organisationId);
      } catch (error) {
        await reportError(error, { where: "fonts:sweep" });
      }
    });
    return Response.json(result.file);
  } catch {
    return new Response(null, { status: 400 });
  }
}

/**
 * Send a file to a signed address from `prepareUploads` (P4.4). A separate
 * file with no server imports, so the browser can use it.
 */
/** Send a file to a signed address from `prepareUploads`. Works in the browser and in tests. */
export async function putToSignedUrl(
  signedUrl: string,
  file: Blob,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number }> {
  const response = await fetchImpl(signedUrl, {
    method: "PUT",
    headers: {
      "content-type": file.type,
      "cache-control": "max-age=31536000",
      "x-upsert": "false",
    },
    body: file,
  });
  return { ok: response.ok, status: response.status };
}

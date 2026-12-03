import { ClaudeApiError, type ClaudeClient } from "@/ai";

/**
 * The AI client with a deadline (P7.10). The import runs in one server
 * function, which Vercel ends at `maxDuration` (300 s on Hobby). The client's
 * own timeout is per call, and a forced tool call may be retried and repaired
 * several times, so without this a slow AI could take the import past the
 * limit and the person would get a bare 504 with nothing saved or explained.
 *
 * A call made after `deadline` fails at once; a call still running when it
 * passes is abandoned. Both are `ClaudeApiError("timeout")` and not
 * retryable, so the forced tool loop stops and the import reports that the AI
 * could not write the site. An abandoned call may still be billed; its tokens
 * are not known and so not logged (the usage row keeps the tokens of the calls
 * that answered).
 */
export function withDeadline(
  client: ClaudeClient,
  deadline: number,
  clock: () => number = Date.now,
): ClaudeClient {
  const late = () =>
    new ClaudeApiError(
      "timeout",
      "The import's time for the AI ran out before it answered.",
      { retryable: false },
    );
  return {
    messages: {
      async create(params) {
        const left = deadline - clock();
        if (left <= 0) throw late();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            client.messages.create(params),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(late()), left);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  };
}

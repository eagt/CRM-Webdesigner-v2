import { describe, expect, it, vi } from "vitest";
import { normaliseBaseUrl, providerConfigSchema } from "@/ai/providers";
import {
  LOCAL_AI,
  setUpLocalAi,
} from "../../tools/local-setup/ai-provider.mjs";

const allowed = { AI_ALLOW_LOCAL_SERVICE: "true" };

function run({
  env = allowed as Record<string, string>,
  models = ["qwen2.5-crm:latest"],
  reachable = true,
  inserted = true,
} = {}) {
  const sql = vi.fn((query: string) => {
    void query;
    return inserted ? "org-1\nINSERT 0 1" : "INSERT 0 0";
  });
  const fetch = vi.fn(async () => {
    if (!reachable) throw new Error("connect ECONNREFUSED");
    return Response.json({ models: models.map((name) => ({ name })) });
  });
  const result = setUpLocalAi({
    env,
    sql,
    fetch,
    organisationId: "org-1",
    userId: "user-1",
  });
  return { sql, fetch, result };
}

describe("db:dev-setup AI service", () => {
  it("saves the local Ollama model without a key and keeps a saved choice", async () => {
    const { sql, result } = run();
    await expect(result).resolves.toContain("qwen2.5-crm");
    expect(sql).toHaveBeenCalledTimes(1);
    const query = sql.mock.calls[0]?.[0] ?? "";
    expect(query).toContain("insert into ai_provider_settings");
    expect(query).toContain(
      "values ('org-1', 'openai_compatible', 'http://localhost:11434/v1', 'qwen2.5-crm', 'user-1')",
    );
    expect(query).toContain("on conflict (organisation_id) do nothing");
    expect(query).not.toContain("encrypted_key");
  });

  it("says so when a choice is already saved", async () => {
    await expect(run({ inserted: false }).result).resolves.toContain(
      "already saved",
    );
  });

  it("writes only a choice the app accepts", () => {
    expect(normaliseBaseUrl(LOCAL_AI.baseUrl)).toEqual({
      ok: true,
      url: LOCAL_AI.baseUrl,
    });
    expect(
      providerConfigSchema.safeParse({
        kind: "openai_compatible",
        baseUrl: LOCAL_AI.baseUrl,
        model: LOCAL_AI.model,
      }).success,
    ).toBe(true);
  });

  it.each([
    ["a local service is not allowed", { env: {} }, "AI_ALLOW_LOCAL_SERVICE"],
    ["Ollama is not running", { reachable: false }, "not running"],
    ["the model is missing", { models: ["qwen2.5:7b"] }, "not installed"],
  ])("writes nothing when %s", async (_name, options, message) => {
    const { sql, result } = run(options);
    await expect(result).resolves.toContain(message);
    expect(sql).not.toHaveBeenCalled();
  });
});

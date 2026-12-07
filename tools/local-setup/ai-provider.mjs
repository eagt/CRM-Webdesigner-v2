// The local AI service for `pnpm db:dev-setup`: a free Ollama model on this
// machine. It never replaces a choice already saved, and writes nothing when
// the app could not use the model.

export const LOCAL_AI = {
  baseUrl: "http://localhost:11434/v1",
  model: "qwen2.5-crm",
};

const SKIPPED = "AI service not set:";

/**
 * @param {object} options
 * @param {Record<string, string>} options.env The values of .env.local.
 * @param {(query: string) => string} options.sql Runs a query on the local database.
 * @param {(url: string) => Promise<Response>} options.fetch
 * @param {string} options.organisationId
 * @param {string} options.userId
 * @returns {Promise<string>} What happened, for the console.
 */
export async function setUpLocalAi({
  env,
  sql,
  fetch,
  organisationId,
  userId,
}) {
  const { baseUrl, model } = LOCAL_AI;
  if (env.AI_ALLOW_LOCAL_SERVICE !== "true") {
    return `${SKIPPED} add AI_ALLOW_LOCAL_SERVICE=true to .env.local.`;
  }

  let installed;
  try {
    const res = await fetch(new URL("/api/tags", baseUrl).href);
    if (!res.ok) throw new Error(`status ${res.status}`);
    installed = (await res.json()).models.map((m) => m.name);
  } catch {
    return `${SKIPPED} Ollama is not running. Start it, then run this again.`;
  }
  if (!installed.includes(`${model}:latest`)) {
    return `${SKIPPED} the Ollama model ${model} is not installed.`;
  }

  const output = sql(
    `insert into ai_provider_settings (organisation_id, kind, base_url, model, updated_by) values ('${organisationId}', 'openai_compatible', '${baseUrl}', '${model}', '${userId}') on conflict (organisation_id) do nothing returning organisation_id`,
  );
  return output.includes(organisationId)
    ? `AI service set: Ollama, ${model}.`
    : "AI service already saved: left as it is.";
}

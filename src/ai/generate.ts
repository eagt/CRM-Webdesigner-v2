import type { z } from "zod";
import {
  DEFAULT_TEMPLATE,
  questionnaireAnswersSchema,
  starterSpec,
  templateForAnswers,
  type QuestionnaireAnswers,
  type SiteSpec,
  type SiteTemplate,
} from "@/spec";
import { applyContent } from "./apply";
import {
  ClaudeApiError,
  DEFAULT_CLAUDE_MODEL,
  type ClaudeClient,
  type ClaudeContentBlock,
  type ClaudeMessage,
  type ClaudeMessageParams,
} from "./client";
import {
  generatedContentSchema,
  planContent,
  planSection,
  type ContentPlan,
  type GeneratedContent,
  type Slot,
} from "./content";
import { buildRequest, TOOL_NAME } from "./prompt";

/**
 * Questionnaire answers to written content (P3.3): one forced tool call, the
 * answer validated with Zod, and when it is not valid the issues are sent back
 * so the model can repair it. Transient API failures are retried with a
 * backoff. Nothing here knows about a database or a user.
 *
 * Budget: at most `1 + maxRepairs` model calls succeed in reaching the model
 * for validation, and each call is tried at most `1 + maxRetries` times. The
 * token usage of EVERY call (also failed validations) is added up and is on
 * the result and on the error, for the cost log (P3.7).
 */

export type AiErrorCode =
  /** The API failed and retries ran out (see `cause`), or it refused the request. */
  | "api_error"
  /** No answer in time (the request and any retries). */
  | "timeout"
  /** The model answered without calling the tool (a refusal, or plain text). */
  | "no_output"
  /** The answer was cut off by the token limit: raise `maxTokens`. */
  | "truncated"
  /** Still not valid after the repairs; `issues` says where. */
  | "invalid_output";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** Model calls that reached the API and answered. */
  calls: number;
}

export class AiGenerationError extends Error {
  readonly code: AiErrorCode;
  readonly issues: readonly z.core.$ZodIssue[];
  readonly usage: TokenUsage;

  constructor(
    code: AiErrorCode,
    message: string,
    details: {
      issues?: readonly z.core.$ZodIssue[];
      usage: TokenUsage;
      cause?: unknown;
    },
  ) {
    super(message, { cause: details.cause });
    this.name = "AiGenerationError";
    this.code = code;
    this.issues = details.issues ?? [];
    this.usage = details.usage;
  }
}

export interface GenerateOptions {
  client: ClaudeClient;
  answers: unknown;
  /** The template whose section order the plan follows. Default `DEFAULT_TEMPLATE`. */
  template?: SiteTemplate;
  /** Replaces the plan made from the answers (P3.6: `planSection` for one section). */
  plan?: ContentPlan;
  model?: string;
  maxTokens?: number;
  /** How many times an invalid answer is sent back. Default 2. */
  maxRepairs?: number;
  /** How many times a failed API call is retried. Default 2. */
  maxRetries?: number;
  /** First retry delay in ms (doubles each time). Default 1000. */
  retryDelayMs?: number;
  /** For tests: replaces the real wait. */
  sleep?: (ms: number) => Promise<void>;
}

export interface GeneratedResult {
  content: GeneratedContent;
  plan: ContentPlan;
  usage: TokenUsage;
  model: string;
  /** Model calls made (1 when the first answer was valid). */
  attempts: number;
}

export const DEFAULT_MAX_TOKENS = 4096;
const realSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The issues as short lines the model can act on. */
function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map(
      (issue) =>
        `- ${issue.path.length ? issue.path.join(".") : "(root)"}: ${issue.message}`,
    )
    .join("\n");
}

async function callWithRetries(
  client: ClaudeClient,
  params: ClaudeMessageParams,
  opts: {
    maxRetries: number;
    retryDelayMs: number;
    sleep: (ms: number) => Promise<void>;
  },
): Promise<ClaudeMessage> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await client.messages.create(params);
    } catch (error) {
      const retryable = error instanceof ClaudeApiError && error.retryable;
      if (!retryable || attempt >= opts.maxRetries) throw error;
      await opts.sleep(error.retryAfterMs ?? opts.retryDelayMs * 2 ** attempt);
    }
  }
}

/** How a forced tool call is repaired and retried (shared by the questionnaire and the URL path). */
export interface ForcedToolOptions<T> {
  client: ClaudeClient;
  /** The request; its `tool_choice` must force `toolName`. */
  request: ClaudeMessageParams;
  toolName: string;
  /** The schema the tool's input must pass. */
  schema: z.ZodType<T>;
  /** Correct a known response-shape variation before schema validation. */
  normalizeInput?: (input: unknown) => unknown;
  maxRepairs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * One forced tool call, its input validated with `schema`; an invalid input is
 * sent back as a `tool_result` error listing the issues (up to `maxRepairs`),
 * and a transient API failure is retried with a backoff (up to `maxRetries`).
 * The usage of every answered call is summed, also on the error.
 */
export async function runForcedTool<T>(
  options: ForcedToolOptions<T>,
): Promise<{ data: T; usage: TokenUsage; model: string; attempts: number }> {
  const { request, toolName, schema } = options;
  const maxRepairs = options.maxRepairs ?? 2;
  const retry = {
    maxRetries: options.maxRetries ?? 2,
    retryDelayMs: options.retryDelayMs ?? 1000,
    sleep: options.sleep ?? realSleep,
  };
  const messages = [...request.messages];
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, calls: 0 };
  let lastIssues: readonly z.core.$ZodIssue[] = [];

  for (let attempt = 0; attempt <= maxRepairs; attempt += 1) {
    let reply: ClaudeMessage;
    try {
      reply = await callWithRetries(
        options.client,
        { ...request, messages },
        retry,
      );
    } catch (cause) {
      throw new AiGenerationError(
        cause instanceof ClaudeApiError && cause.kind === "timeout"
          ? "timeout"
          : "api_error",
        cause instanceof Error ? cause.message : "The AI request failed",
        { usage, cause },
      );
    }
    usage.calls += 1;
    usage.inputTokens += reply.usage.input_tokens;
    usage.outputTokens += reply.usage.output_tokens;

    if (reply.stop_reason === "max_tokens") {
      throw new AiGenerationError(
        "truncated",
        "The AI answer was cut off by the token limit",
        { usage },
      );
    }
    const toolCalls = reply.content.filter(
      (block): block is Extract<ClaudeContentBlock, { type: "tool_use" }> =>
        block.type === "tool_use",
    );
    const call = toolCalls.find((block) => block.name === toolName);
    if (!call) {
      throw new AiGenerationError(
        "no_output",
        reply.stop_reason === "refusal"
          ? "The AI declined to write this content"
          : "The AI did not return the content",
        { usage },
      );
    }

    const parsed = schema.safeParse(
      options.normalizeInput?.(call.input) ?? call.input,
    );
    if (parsed.success) {
      return {
        data: parsed.data,
        usage,
        model: reply.model,
        attempts: usage.calls,
      };
    }
    lastIssues = parsed.error.issues;
    if (attempt === maxRepairs) break;

    // Send the answer back with what is wrong. Every tool call needs a result.
    messages.push(
      { role: "assistant", content: reply.content },
      {
        role: "user",
        content: toolCalls.map((block) =>
          block === call
            ? {
                type: "tool_result" as const,
                tool_use_id: block.id,
                is_error: true,
                content: `The content is not valid. Fix these problems and call ${toolName} again with the complete corrected content:\n${describeIssues(lastIssues)}`,
              }
            : {
                type: "tool_result" as const,
                tool_use_id: block.id,
                is_error: true,
                content: "Unknown tool.",
              },
        ),
      },
    );
  }

  throw new AiGenerationError(
    "invalid_output",
    `The AI content was still not valid after ${maxRepairs} repair${maxRepairs === 1 ? "" : "s"}`,
    { issues: lastIssues, usage },
  );
}

export async function generateContent(
  options: GenerateOptions,
): Promise<GeneratedResult> {
  const answers = questionnaireAnswersSchema.parse(options.answers);
  const plan = options.plan ?? planContent(answers, options.template);
  const request = buildRequest(plan, answers, {
    model: options.model ?? DEFAULT_CLAUDE_MODEL,
    maxTokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
  });
  const result = await runForcedTool({
    ...options,
    request,
    toolName: TOOL_NAME,
    schema: generatedContentSchema(plan, answers),
    normalizeInput: normalizeHeroButton,
  });
  return {
    content: result.data,
    plan,
    usage: result.usage,
    model: result.model,
    attempts: result.attempts,
  };
}

/** Some models interpret the prompt's former dotted field name literally. */
function normalizeHeroButton(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const object = input as Record<string, unknown>;
  const hero = object.hero;
  if (
    !Object.hasOwn(object, "hero.buttonLabel") ||
    !hero ||
    typeof hero !== "object" ||
    Array.isArray(hero) ||
    Object.hasOwn(hero, "buttonLabel")
  )
    return input;
  const { ["hero.buttonLabel"]: buttonLabel, ...rest } = object;
  return { ...rest, hero: { ...hero, buttonLabel } };
}

/**
 * Rewrites the text of one slot (P3.6): the same call, repair and retry as
 * `generateContent`, with a plan of that single slot, so one section costs one
 * small request, not the whole site. `heroButton` says the stored hero has a
 * button whose label may change. Place the text with `applySectionContent`.
 */
export async function generateSectionContent(
  options: Omit<GenerateOptions, "plan"> & {
    slot: Slot;
    heroButton?: boolean;
  },
): Promise<GeneratedResult> {
  const { slot, heroButton, ...rest } = options;
  const plan = planSection(slot, {
    ...(rest.template ? { template: rest.template } : {}),
    ...(heroButton === undefined ? {} : { heroButton }),
  });
  return generateContent({ ...rest, plan });
}

export interface GenerateSpecOptions extends GenerateOptions {
  /** Passed to `starterSpec`; the repository replaces `meta.id` on write. */
  siteId?: string;
  now?: Date;
  updatedBy: string;
}

/**
 * The whole step: the starter spec for the answers, the AI text, and the text
 * placed in the spec. The result is a valid `SiteSpec` ready for `saveSite`.
 */
export async function generateSpecFromAnswers(
  options: GenerateSpecOptions,
): Promise<{
  spec: SiteSpec;
  warnings: string[];
  usage: TokenUsage;
  model: string;
  attempts: number;
}> {
  const answers: QuestionnaireAnswers = questionnaireAnswersSchema.parse(
    options.answers,
  );
  const now = options.now ?? new Date();
  const template = options.template ?? templateForAnswers(answers);
  const starter = starterSpec(answers, {
    siteId: options.siteId ?? "pending",
    now: now.toISOString(),
    updatedBy: options.updatedBy,
    template,
  });
  const result = await generateContent({ ...options, answers, template });
  const { spec, warnings } = applyContent(starter, answers, result);
  return {
    spec,
    warnings,
    usage: result.usage,
    model: result.model,
    attempts: result.attempts,
  };
}

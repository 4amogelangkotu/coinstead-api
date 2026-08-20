import Anthropic from "@anthropic-ai/sdk";
import { ApiError } from "../utils/ApiError";
import { env } from "./env";

export function getAnthropicClient(): Anthropic {
  if (!env.anthropicApiKey) {
    throw new ApiError(500, "ANTHROPIC_API_KEY is not configured on the server");
  }
  return new Anthropic({ apiKey: env.anthropicApiKey });
}

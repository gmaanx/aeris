import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";
import type { AiProvider } from "./decision.js";
import { parseJsonObject } from "./decision.js";
import { estimateGroqCostUsd } from "./cost.js";

export class GeminiProvider implements AiProvider {
  readonly id = "gemini" as const;
  constructor(private readonly apiKey: string, private readonly model: string) {
    if (!apiKey || !model) throw new Error("Gemini requires an explicit API key and verified model ID");
  }
  async decide(input: { system: string; user: string; signal: AbortSignal }): Promise<unknown> {
    const client = new GoogleGenAI({ apiKey: this.apiKey });
    const response = await client.models.generateContent({ model: this.model, contents: input.user, config: { systemInstruction: input.system, responseMimeType: "application/json", maxOutputTokens: 600, abortSignal: input.signal } });
    return { parsed: parseJsonObject(response.text ?? ""), usage: { inputTokens: response.usageMetadata?.promptTokenCount ?? 0, outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0, estimatedCostUsd: undefined } };
  }
}

export class GroqProvider implements AiProvider {
  readonly id = "groq" as const;
  private readonly client: Groq;
  constructor(apiKey: string, private readonly model: string) {
    if (!apiKey || !model) throw new Error("Groq requires an explicit API key and model ID");
    this.client = new Groq({ apiKey, maxRetries: 0 });
  }
  async decide(input: { system: string; user: string; signal: AbortSignal }): Promise<unknown> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.1,
      max_completion_tokens: 600,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
    }, { signal: input.signal });
    const inputTokens = response.usage?.prompt_tokens ?? 0;
    const outputTokens = response.usage?.completion_tokens ?? 0;
    return { parsed: parseJsonObject(response.choices[0]?.message.content ?? ""), usage: { inputTokens, outputTokens, estimatedCostUsd: estimateGroqCostUsd(this.model, inputTokens, outputTokens) } };
  }
}

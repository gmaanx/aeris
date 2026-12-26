import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { mkdir } from "node:fs/promises";
import { z } from "zod";

export const ownerConfigSchema = z.object({
  provider: z.enum(["auto", "gemini", "groq", "off"]),
  model: z.string().trim().max(200),
  budgets: z.object({
    dailyRequests: z.number().int().min(0).max(100_000),
    monthlyRequests: z.number().int().min(0).max(1_000_000),
    dailyCostUsd: z.number().min(0).max(100_000),
    monthlyCostUsd: z.number().min(0).max(1_000_000),
  }),
  instructions: z.string().max(4_000),
  context: z.object({ maxMessages: z.number().int().min(1).max(100), maxChars: z.number().int().min(100).max(100_000) }),
  delays: z.object({ minMs: z.number().int().min(0).max(86_400_000), maxMs: z.number().int().min(0).max(86_400_000) }),
  safeMode: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.delays.maxMs < value.delays.minMs) ctx.addIssue({ code: "custom", path: ["delays", "maxMs"], message: "maxMs must be at least minMs" });
});

export type OwnerConfig = z.infer<typeof ownerConfigSchema>;
export type OwnerConfigPatch = z.input<typeof ownerConfigPatchSchema>;

const ownerConfigPatchSchema = z.object({
  provider: z.enum(["auto", "gemini", "groq", "off"]).optional(),
  model: z.string().trim().max(200).optional(),
  budgets: ownerConfigSchema.shape.budgets.partial().optional(),
  instructions: z.string().max(4_000).optional(),
  context: ownerConfigSchema.shape.context.partial().optional(),
  delays: ownerConfigSchema.shape.delays.partial().optional(),
  safeMode: z.boolean().optional(),
}).strict();

export interface OwnerConfigPublic extends OwnerConfig {
  credentials: { geminiConfigured: boolean; groqConfigured: boolean };
}

export function defaultOwnerConfig(input: { aiEnabled?: boolean; allowExternalAi?: boolean; geminiModel?: string; groqModel?: string; geminiConfigured?: boolean; groqConfigured?: boolean }): OwnerConfig {
  const gemini = Boolean(input.geminiConfigured && input.geminiModel);
  const groq = Boolean(input.groqConfigured && input.groqModel);
  const safeMode = !(input.aiEnabled && input.allowExternalAi && (gemini || groq));
  return {
    provider: safeMode ? "off" : gemini ? "gemini" : groq ? "groq" : "off",
    model: gemini ? input.geminiModel ?? "" : input.groqModel ?? "",
    budgets: { dailyRequests: 30, monthlyRequests: 500, dailyCostUsd: input.aiEnabled ? 0.5 : 0, monthlyCostUsd: input.aiEnabled ? 5 : 0 },
    instructions: "",
    context: { maxMessages: 8, maxChars: 5_000 },
    delays: { minMs: 0, maxMs: 0 },
    safeMode,
  };
}

/** Owner-editable runtime configuration. Credentials are deliberately not part of this object. */
export class OwnerConfigManager {
  private config: OwnerConfig;
  private readonly listeners = new Set<(config: OwnerConfig) => void>();

  constructor(initial: OwnerConfig, private readonly filePath?: string, private readonly credentials = { geminiConfigured: false, groqConfigured: false }) {
    this.config = ownerConfigSchema.parse(initial);
  }

  static async load(initial: OwnerConfig, filePath: string, credentials?: { geminiConfigured: boolean; groqConfigured: boolean }): Promise<OwnerConfigManager> {
    let value = initial;
    try {
      const parsed = JSON.parse(await readFile(filePath, "utf8")) as unknown;
      value = ownerConfigSchema.parse({ ...initial, ...(parsed && typeof parsed === "object" ? parsed : {}) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") value = initial;
    }
    return new OwnerConfigManager(value, filePath, credentials);
  }

  get(): OwnerConfig { return structuredClone(this.config); }

  public(): OwnerConfigPublic {
    return { ...this.get(), credentials: { ...this.credentials } };
  }

  onChange(listener: (config: OwnerConfig) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async update(input: unknown): Promise<OwnerConfigPublic> {
    const parsed = ownerConfigPatchSchema.safeParse(input);
    if (!parsed.success) throw new Error("invalid_owner_config");
    let next: OwnerConfig;
    try {
      next = ownerConfigSchema.parse({
        ...this.config,
        ...parsed.data,
        budgets: { ...this.config.budgets, ...parsed.data.budgets },
        context: { ...this.config.context, ...parsed.data.context },
        delays: { ...this.config.delays, ...parsed.data.delays },
      });
    } catch {
      throw new Error("invalid_owner_config");
    }
    this.config = next;
    if (this.filePath) {
      await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
      const temporary = `${this.filePath}.tmp-${process.pid}`;
      await writeFile(temporary, `${JSON.stringify(this.config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      await rename(temporary, this.filePath);
    }
    for (const listener of this.listeners) listener(this.get());
    return this.public();
  }
}

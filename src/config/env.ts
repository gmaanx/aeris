import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  AERIS_PUBLIC_ORIGIN: z.string().url().optional(),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3400),
  DATA_DIR: z.string().default("./data"),
  AERIS_SESSION_KEY: z.string().optional(),
  AERIS_ADMIN_PASSWORD: z.string().optional(),
  AERIS_AI_ENABLED: z.enum(["true", "false"]).default("false"),
  AERIS_GATEWAY: z.enum(["mock", "zalo"]).default("mock"),
  AERIS_SESSION_FILE: z.string().default("./data/zalo.session.enc"),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default(""),
  GROQ_MODEL: z.string().default("openai/gpt-oss-20b"),
  AERIS_AI_ALLOW_EXTERNAL: z.enum(["true", "false"]).default("false"),
});

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.parse(source);
  if (parsed.NODE_ENV === "production") {
    if (!parsed.AERIS_ADMIN_PASSWORD) throw new Error("AERIS_ADMIN_PASSWORD must not be empty in production");
    if (parsed.AERIS_ADMIN_PASSWORD.length < 8) console.warn("Warning: AERIS_ADMIN_PASSWORD is weak; use a longer unique password when possible.");
    if (!parsed.AERIS_SESSION_KEY) throw new Error("AERIS_SESSION_KEY is required in production");
    if (parsed.HOST !== "127.0.0.1" && parsed.HOST !== "::1" && parsed.HOST !== "localhost") throw new Error("Production listener must remain loopback-only; expose through authenticated private HTTPS proxy");
  }
  return { ...parsed, aiEnabled: parsed.AERIS_AI_ENABLED === "true" };
}

export async function loadEnvironmentFile(filename = ".env"): Promise<void> {
  const { readFile } = await import("node:fs/promises");
  let text: string;
  try { text = await readFile(filename, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) throw new Error(`Invalid .env line for key ${line.split("=")[0]?.slice(0, 64) ?? "unknown"}`);
    const key = match[1]!;
    if (process.env[key] !== undefined) continue;
    let value = match[2] ?? "";
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/\\"/g, '"');
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1).replace(/''/g, "'");
    else value = value.replace(/\s+#.*$/, "").trim();
    process.env[key] = value;
  }
}

import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3400),
  DATA_DIR: z.string().default("./data"),
  AERIS_SESSION_KEY: z.string().optional(),
  AERIS_ADMIN_PASSWORD: z.string().optional(),
  AERIS_AI_ENABLED: z.enum(["true", "false"]).default("false"),
});

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.parse(source);
  if (parsed.NODE_ENV === "production") {
    if (!parsed.AERIS_ADMIN_PASSWORD || parsed.AERIS_ADMIN_PASSWORD.length < 16) {
      throw new Error("AERIS_ADMIN_PASSWORD must be at least 16 characters in production");
    }
    if (!parsed.AERIS_SESSION_KEY) throw new Error("AERIS_SESSION_KEY is required in production");
    if (parsed.HOST === "0.0.0.0") throw new Error("Public bind is refused; use private access or an explicit protected reverse proxy");
  }
  return { ...parsed, aiEnabled: parsed.AERIS_AI_ENABLED === "true" };
}


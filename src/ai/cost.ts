export function estimateGroqCostUsd(model: string, inputTokens: number, outputTokens: number): number | undefined {
  const rates: Record<string, { input: number; output: number }> = {
    "openai/gpt-oss-20b": { input: 0.17, output: 0.36 },
    "openai/gpt-oss-120b": { input: 0.33, output: 0.71 },
  };
  const rate = rates[model];
  if (!rate) return undefined;
  return (Math.max(0, inputTokens) * rate.input + Math.max(0, outputTokens) * rate.output) / 1_000_000;
}


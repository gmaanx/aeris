import { describe, expect, it } from "vitest";
import { estimateGroqCostUsd } from "../src/ai/cost.js";

describe("conservative AI cost accounting", () => {
  it("estimates supported Groq production model usage", () => {
    expect(estimateGroqCostUsd("openai/gpt-oss-20b", 1_000_000, 1_000_000)).toBeCloseTo(0.53);
    expect(estimateGroqCostUsd("unverified-model", 10, 10)).toBeUndefined();
  });
});

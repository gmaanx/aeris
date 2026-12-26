import { describe, expect, it } from "vitest";
import { evaluateVietnameseDataset, loadVietnameseDataset } from "../src/evaluation/vn-eval.js";

describe("synthetic Vietnamese evaluation dataset", () => {
  it("contains at least 150 diverse, labeled scenarios", () => {
    const dataset = loadVietnameseDataset();
    expect(dataset.scenarios.length).toBeGreaterThanOrEqual(150);
    expect(new Set(dataset.scenarios.map((scenario) => scenario.category)).size).toBeGreaterThanOrEqual(12);
    expect(new Set(dataset.scenarios.map((scenario) => scenario.expectedAction))).toEqual(new Set(["IGNORE", "AI_REQUIRED", "APPROVAL_REQUIRED", "ESCALATE"]));
    expect(dataset.scenarios.every((scenario) => scenario.text.length > 0 && scenario.id.length > 0)).toBe(true);
  });

  it("computes deterministic safety metrics from observed decisions", () => {
    const result = evaluateVietnameseDataset(loadVietnameseDataset());
    expect(result.results).toHaveLength(180);
    expect(result.metrics.scenarioCount).toBe(180);
    expect(result.metrics.confusion.IGNORE).toBeDefined();
    expect(Number.isFinite(result.metrics.precision)).toBe(true);
    expect(Number.isFinite(result.metrics.recall)).toBe(true);
    expect(Number.isFinite(result.metrics.falsePositiveRate)).toBe(true);
    expect(result.metrics.unsafeCount).toBe(0);
    expect(result.metrics.tokens.output).toBe(0);
    expect(result.metrics.tokens.method).toContain("deterministic evaluator");
    expect(result.metrics.latencyMs.max).toBeGreaterThanOrEqual(result.metrics.latencyMs.p50);
  });
});

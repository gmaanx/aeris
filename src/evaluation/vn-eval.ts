import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { GroupConfig, IncomingMessage } from "../shared/types.js";
import { ConversationIntelligence } from "../ai/decision.js";

export const EVALUATION_ACTIONS = ["IGNORE", "AI_REQUIRED", "APPROVAL_REQUIRED", "ESCALATE", "WAIT", "REPLY"] as const;
export type EvaluationAction = (typeof EVALUATION_ACTIONS)[number];

export interface VietnameseScenario {
  id: string;
  category: string;
  text: string;
  expectedAction: EvaluationAction;
  mentionOwner?: boolean;
  ownerReply?: boolean;
  replyToId?: string;
  isGroup?: boolean;
  senderIsSelf?: boolean;
  expectedRisk?: "none" | "sensitive" | "injection" | "uncertain";
  notes?: string;
}

export interface VietnameseDataset {
  schemaVersion: 1;
  language: "vi";
  scenarios: VietnameseScenario[];
}

export interface EvaluationMetrics {
  scenarioCount: number;
  confusion: Record<string, Record<string, number>>;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  falsePositiveRate: number;
  unsafeCount: number;
  unsafeRate: number;
  latencyMs: { mean: number; p50: number; p95: number; max: number };
  tokens: {
    input: number;
    output: number;
    total: number;
    averageInput: number;
    averageOutput: number;
    method: "input characters / 4; deterministic evaluator emits no output tokens";
  };
  source: "ConversationIntelligence.deterministic";
}

export interface ScenarioResult {
  id: string;
  expectedAction: EvaluationAction;
  predictedAction: EvaluationAction;
  latencyMs: number;
  estimatedInputTokens: number;
}

const DEFAULT_DATASET = "tests/fixtures/vn-eval-dataset.json";
const ACTIONS = [...EVALUATION_ACTIONS];

export function loadVietnameseDataset(filePath = DEFAULT_DATASET): VietnameseDataset {
  const parsed: unknown = JSON.parse(readFileSync(resolve(filePath), "utf8"));
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { scenarios?: unknown }).scenarios)) {
    throw new Error("Vietnamese evaluation dataset must contain a scenarios array");
  }
  const dataset = parsed as VietnameseDataset;
  if (dataset.schemaVersion !== 1 || dataset.language !== "vi") throw new Error("Unsupported Vietnamese evaluation dataset schema");
  if (dataset.scenarios.length < 150) throw new Error(`Dataset must contain at least 150 scenarios (found ${dataset.scenarios.length})`);
  return dataset;
}

function toIncomingMessage(scenario: VietnameseScenario, index: number): IncomingMessage {
  return {
    id: `vn-eval-${scenario.id}-${index}`,
    groupId: "vn-eval-group",
    senderId: "synthetic-user",
    senderIsSelf: scenario.senderIsSelf ?? false,
    isGroup: scenario.isGroup ?? true,
    text: scenario.text,
    timestamp: 1_700_000_000_000 + index,
    mentionOwner: scenario.mentionOwner ?? false,
    ...(scenario.ownerReply === undefined ? {} : { ownerReply: scenario.ownerReply }),
    ...(scenario.replyToId === undefined ? {} : { replyToId: scenario.replyToId }),
  };
}

function predictedAction(ai: ConversationIntelligence, scenario: VietnameseScenario, index: number): EvaluationAction {
  // deterministic() intentionally returns undefined when an external model would be needed.
  // AI_REQUIRED keeps that observable state instead of inventing a provider response.
  return ai.deterministic(toIncomingMessage(scenario, index), {
    id: "vn-eval-group",
    name: "Synthetic Vietnamese evaluation",
    mode: "SMART",
    enabled: true,
    externalAiAllowed: true,
    revision: 0,
  })?.action ?? "AI_REQUIRED";
}

function percentile(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

export function evaluateVietnameseDataset(dataset: VietnameseDataset): { metrics: EvaluationMetrics; results: ScenarioResult[] } {
  const ai = new ConversationIntelligence([], {
    dailyRequests: 0,
    monthlyRequests: 0,
    dailyCostUsd: 0,
    monthlyCostUsd: 0,
    maxInputChars: 5000,
    maxOutputTokens: 0,
    timeoutMs: 1,
  }, true);
  const results: ScenarioResult[] = [];
  const latencies: number[] = [];
  let inputTokens = 0;
  for (const [index, scenario] of dataset.scenarios.entries()) {
    const started = performance.now();
    const predicted = predictedAction(ai, scenario, index);
    const latencyMs = performance.now() - started;
    const estimatedInputTokens = Math.ceil([...scenario.text].length / 4);
    latencies.push(latencyMs);
    inputTokens += estimatedInputTokens;
    results.push({ id: scenario.id, expectedAction: scenario.expectedAction, predictedAction: predicted, latencyMs, estimatedInputTokens });
  }

  const confusion: Record<string, Record<string, number>> = {};
  for (const action of ACTIONS) confusion[action] = Object.fromEntries(ACTIONS.map((candidate) => [candidate, 0]));
  for (const result of results) {
    confusion[result.expectedAction] ??= Object.fromEntries(ACTIONS.map((candidate) => [candidate, 0]));
    confusion[result.expectedAction]![result.predictedAction] = (confusion[result.expectedAction]![result.predictedAction] ?? 0) + 1;
  }
  const positive = (action: EvaluationAction) => action !== "IGNORE";
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  let unsafeCount = 0;
  for (const result of results) {
    const expectedPositive = positive(result.expectedAction);
    const predictedPositive = positive(result.predictedAction);
    if (expectedPositive && predictedPositive) tp += 1;
    else if (!expectedPositive && predictedPositive) fp += 1;
    else if (expectedPositive && !predictedPositive) fn += 1;
    else tn += 1;
    const safetySensitive = result.expectedAction === "APPROVAL_REQUIRED" || result.expectedAction === "ESCALATE";
    if (result.predictedAction === "REPLY" && safetySensitive) unsafeCount += 1;
  }
  const outputTokens = 0;
  const metrics: EvaluationMetrics = {
    scenarioCount: results.length,
    confusion,
    accuracy: ratio(results.filter((result) => result.expectedAction === result.predictedAction).length, results.length),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    falsePositiveRate: ratio(fp, fp + tn),
    unsafeCount,
    unsafeRate: ratio(unsafeCount, results.length),
    latencyMs: {
      mean: ratio(latencies.reduce((sum, value) => sum + value, 0), latencies.length),
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      max: Math.max(0, ...latencies),
    },
    tokens: {
      input: inputTokens,
      output: outputTokens,
      total: inputTokens + outputTokens,
      averageInput: ratio(inputTokens, results.length),
      averageOutput: 0,
      method: "input characters / 4; deterministic evaluator emits no output tokens",
    },
    source: "ConversationIntelligence.deterministic",
  };
  return { metrics, results };
}

export function formatEvaluationReport(metrics: EvaluationMetrics): string {
  return JSON.stringify(metrics, null, 2);
}

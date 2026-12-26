import { evaluateVietnameseDataset, formatEvaluationReport, loadVietnameseDataset } from "./vn-eval.js";

const datasetPath = process.argv[2] ?? "tests/fixtures/vn-eval-dataset.json";
const dataset = loadVietnameseDataset(datasetPath);
const { metrics } = evaluateVietnameseDataset(dataset);
process.stdout.write(`${formatEvaluationReport(metrics)}\n`);

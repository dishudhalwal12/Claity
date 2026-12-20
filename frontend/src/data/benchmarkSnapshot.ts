import type { Evaluation } from "../types";

/**
 * Exact summary snapshot copied from backend/artifacts/evaluation_report.json.
 * Used as a clearly labeled fallback on the Landing page when the live API is unreachable.
 */
export const BENCHMARK_SNAPSHOT: Pick<
  Evaluation,
  "best_model" | "dataset" | "models" | "adversarial_benchmark_20" | "transformer_test_split"
> = {
  best_model: "HistGradientBoosting",
  dataset: {
    n: 37870,
    clickbait: 20020,
    genuine: 17850,
    spoiler_pairs: 120,
    seed: 42,
  },
  models: {
    "Logistic Regression": {
      accuracy: 0.9527,
      precision: 0.9615,
      recall: 0.9486,
      f1: 0.955,
      roc_auc: 0.9907,
      cv_mean: 0.9534,
      cv_std: 0.0023,
      cv_scores: [0.9569, 0.9513, 0.9545, 0.9506, 0.9538],
      confusion_matrix: [
        [1709, 76],
        [103, 1899],
      ],
      avg_inference_ms: 0.035,
    },
    "Linear SVM (Calibrated)": {
      accuracy: 0.9525,
      precision: 0.962,
      recall: 0.9476,
      f1: 0.9547,
      roc_auc: 0.9905,
      cv_mean: 0.9537,
      cv_std: 0.0023,
      cv_scores: [0.9572, 0.9519, 0.9556, 0.9515, 0.9521],
      confusion_matrix: [
        [1710, 75],
        [105, 1897],
      ],
      avg_inference_ms: 0.038,
    },
    "Random Forest": {
      accuracy: 0.9527,
      precision: 0.9629,
      recall: 0.9471,
      f1: 0.9549,
      roc_auc: 0.9876,
      cv_mean: 0.951,
      cv_std: 0.0018,
      cv_scores: [0.954, 0.9492, 0.952, 0.9499, 0.9499],
      confusion_matrix: [
        [1712, 73],
        [106, 1896],
      ],
      avg_inference_ms: 0.168,
    },
    HistGradientBoosting: {
      accuracy: 0.9554,
      precision: 0.9626,
      recall: 0.9525,
      f1: 0.9576,
      roc_auc: 0.9908,
      cv_mean: 0.9566,
      cv_std: 0.0015,
      cv_scores: [0.9591, 0.9561, 0.9546, 0.9563, 0.9569],
      confusion_matrix: [
        [1711, 74],
        [95, 1907],
      ],
      avg_inference_ms: 0.106,
    },
  },
  adversarial_benchmark_20: {
    "Logistic Regression": { accuracy_20: 19, indian_correct: 5, indian_n: 5, fp: [13], fn: [] },
    "Linear SVM (Calibrated)": { accuracy_20: 19, indian_correct: 5, indian_n: 5, fp: [13], fn: [] },
    "Random Forest": { accuracy_20: 17, indian_correct: 4, indian_n: 5, fp: [13, 15], fn: [1] },
    HistGradientBoosting: { accuracy_20: 18, indian_correct: 5, indian_n: 5, fp: [13], fn: [1] },
    roberta_transformer: { accuracy_20: 20, indian_correct: 5, indian_n: 5, fp: [], fn: [] },
  },
  transformer_test_split: {
    status: "ok",
    model: "ENTUM-AI/roberta-clickbait-classifier",
    accuracy: 0.9847,
    f1: 0.9855,
    roc_auc: 0.9982,
  },
};

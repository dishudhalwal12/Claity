export interface Subscores { baitness: number; curiosity_gap: number; sensationalism: number; informativeness: number; }
export interface TokenHL { token: string; type: "bait" | "info" | "neutral"; weight: number; }
export interface Features { [k: string]: number; }
export interface ScanResult {
  headline: string; risk_score: number; probability: number; verdict: string; tactic: string;
  active_model: string; model_comparison: Record<string, number>; features: Features; subscores: Subscores;
  tokens: TokenHL[]; explanation: string; neutral_rewrite: string; bait_tokens: string[];
  latency_ms: number; token_count: number; model_confidence_f1: number; scan_id?: number;
  alignment_score: number | null; alignment_label?: string; spoiler_type: string | null; spoiler_answer: string;
  top_sentences?: string[]; article?: { url: string; description: string; image: string; paragraph_count: number };
  video_id?: string | null; author?: string; thumbnail_url?: string;
  visual?: VisualMetrics; multimodal?: Multimodal; description?: string; title_description_alignment?: number;
}
export interface VisualMetrics { shock_palette_ratio: number; mean_saturation: number; brightness: number; contrast: number; edge_density: number; visual_exaggeration_score: number; saturation_histogram: number[]; }
export interface Multimodal { multimodal_misleading_score: number; title_bait: number; thumbnail_exaggeration: number; content_mismatch: number; title_description_alignment: number; }
export interface ScanRecord { id: number; headline: string; source: string; channel: string; risk_score: number; verdict: string; probability: number; baitness: number; curiosity_gap: number; sensationalism: number; informativeness: number; tactic: string; model_name: string; latency_ms: number; created_at: string | null; extra: Record<string, unknown>; }
export interface ChannelStat { channel: string; count: number; avg_risk: number; clickbait: number; }
export interface Overview { total_scans: number; channels: Record<string, ChannelStat>; avg_risk: number; clickbait_count: number; best_model: string; best_f1: number | null; hero: HeroData | null; recent: ScanRecord[]; trend: { id: number; risk_score: number; channel: string }[]; }
export interface HeroData { headline: string; risk_score: number; verdict: string; tactic: string; subscores: Subscores; features: Features; model_confidence_f1: number; }
export interface ModelMetrics { accuracy: number; precision: number; recall: number; f1: number; roc_auc: number; cv_mean: number; cv_std: number; cv_scores: number[]; confusion_matrix: number[][]; avg_inference_ms: number; }
export interface Evaluation { best_model: string; models: Record<string, ModelMetrics>; roc_curves: Record<string, { fpr: number[]; tpr: number[] }>; tactic_breakdown: Record<string, { count: number; avg_bait_prob: number; clickbait_share: number }>; top_features: { term: string; weight: number; direction: string }[]; dataset: { n: number; clickbait: number; genuine: number; spoiler_pairs: number; seed: number }; feature_names: string[]; note?: string; }
export interface BatchRow { headline: string; source: string; risk_score: number; verdict: string; probability: number; tactic: string; subscores: Subscores; scan_id?: number; }
export interface BatchResult { stats: { count: number; mean_risk: number; clickbait: number; borderline: number; legitimate: number; worst: BatchRow[] }; rows: BatchRow[]; scored_csv: string; }
export interface SpoilerExample { headline: string; body: string; spoiler_type: string; spoiler_answer: string; }

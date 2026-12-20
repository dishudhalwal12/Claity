export interface Subscores { baitness: number; curiosity_gap: number; sensationalism: number; informativeness: number; }
export interface TokenHL { token: string; type: "bait" | "info" | "neutral"; weight: number; }
export interface Features { [k: string]: number; }
export interface AiAudit { reasoning: string; contradictions: string[]; polished_spoiler: string; neutral_title: string; promise?: string; delivery?: string; neutral_titles?: string[]; }
export interface SlopBreakdown { slop_padding_score: number; filler_density: number; repetition_ratio: number; payoff_delay_score: number; label: string; }
export interface NliResult { entailment: number; neutral: number; contradiction: number; verdict_label: string; status?: string; error?: string; }
export interface ThumbnailOcr { texts: string[]; thumbnail_text: string; thumbnail_text_bait_score: number | null; thumbnail_transcript_alignment: number | null; status?: string; error?: string; }
export interface CommunityBrandingInfo { community_title: string; votes: number; title_drift_score: number; }
export interface TimelineSegment { category: string; start: number; end: number; action_type: string; }
export interface TimelineSegmentsInfo { segments: TimelineSegment[]; non_content_seconds: number; non_content_pct: number | null; highlight_sec: number | null; highlight_url: string | null; }
export interface ChannelTrackRecord { channel_name: string; sample_size: number; clickbait_count: number; avg_risk_score: number; recent_titles: { title: string; risk_score: number; verdict: string }[]; }
export interface DeliveryCard { honesty_score_10: number | null; promise: string; delivery: string; gap_score: number | null; padding_score: number | null; ai_slop_score_10: number | null; ai_slop_label: string; verdict_short: string; source: string; }
export interface Citation { timestamp_sec: number; label: string; excerpt: string; }
export interface ScanError { component: string; error: string; }
export interface AskResult { answer: string; confidence: number; timestamp_sec: number | null; timestamp_label: string | null; jump_url: string | null; evidence_excerpt: string; source: string; provider_used?: string | null; model_used?: string | null; citations?: Citation[]; llm_error?: string | null; errors?: ScanError[]; }
export interface QaSpoiler { span: string; confidence: number; sentence: string; source: string; }
export interface ScanResult {
  headline: string; risk_score: number; probability: number; verdict: string; tactic: string;
  active_model: string; model_comparison: Record<string, number>; features: Features; subscores: Subscores;
  tokens: TokenHL[]; explanation: string; neutral_rewrite: string | null; bait_tokens: string[];
  latency_ms: number; token_count: number; model_confidence_f1: number; scan_id?: number;
  alignment_score: number | null; alignment_label?: string; spoiler_type: string | null; spoiler_answer: string;
  top_sentences?: string[]; article?: { url: string; description: string; image: string; paragraph_count: number };
  video_id?: string | null; author?: string; thumbnail_url?: string;
  visual?: VisualMetrics; multimodal?: Multimodal; description?: string; title_description_alignment?: number;
  thumbnail_source?: "url" | "upload" | "none";
  transcript_status?: "ok" | "unavailable" | "error" | "whisper_fallback" | "whisper_audio" | "browser_captions";
  model_profile?: "full" | "lite";
  alignment_source?: "SBERT" | "TF-IDF" | "error" | null;
  qa_spoiler?: QaSpoiler | null;
  ai_audit?: AiAudit | null;
  transcript_char_count?: number;
  title_risk_score?: number; title_verdict?: string;
  payoff_timestamp_sec?: number | null; payoff_url?: string | null; payoff_ratio?: number | null;
  viewer_action?: string; slop?: SlopBreakdown | null; nli?: NliResult | null;
  thumbnail_ocr?: ThumbnailOcr | null;
  community_branding?: CommunityBrandingInfo | null; timeline_segments?: TimelineSegmentsInfo | null;
  channel_track_record?: ChannelTrackRecord | null;
  delivery_card?: DeliveryCard | null;
  errors?: ScanError[]; llm_error?: string | null; evidence_status?: string;
}
export interface VisualMetrics { shock_palette_ratio: number; mean_saturation: number; brightness: number; contrast: number; edge_density: number; visual_exaggeration_score: number; saturation_histogram: number[]; }
export interface Multimodal { multimodal_misleading_score: number; title_bait: number; thumbnail_exaggeration: number; content_mismatch: number | null; title_description_alignment: number | null; }
export interface ScanRecord { id: number; headline: string; source: string; channel: string; risk_score: number; verdict: string; probability: number; baitness: number; curiosity_gap: number; sensationalism: number; informativeness: number; tactic: string; model_name: string; latency_ms: number; created_at: string | null; extra: Record<string, unknown>; }
export interface ChannelStat { channel: string; count: number; avg_risk: number; clickbait: number; }
export interface Overview { total_scans: number; channels: Record<string, ChannelStat>; avg_risk: number; clickbait_count: number; best_model: string; best_f1: number | null; hero: HeroData | null; recent: ScanRecord[]; trend: { id: number; risk_score: number; channel: string }[]; }
export interface HeroData { headline: string; risk_score: number; verdict: string; tactic: string; subscores: Subscores; features: Features; model_confidence_f1: number; }
export interface ModelMetrics { accuracy: number; precision: number; recall: number; f1: number; roc_auc: number; cv_mean: number; cv_std: number; cv_scores: number[]; confusion_matrix: number[][]; avg_inference_ms: number; }
export interface AdversarialScore { accuracy_20: number; indian_correct: number; indian_n: number; fp: number[]; fn: number[]; }
export interface Evaluation { best_model: string; models: Record<string, ModelMetrics>; roc_curves: Record<string, { fpr: number[]; tpr: number[] }>; tactic_breakdown: Record<string, { count: number; avg_bait_prob: number; clickbait_share: number }>; top_features: { term: string; weight: number; direction: string }[]; dataset: { n: number; clickbait: number; genuine: number; spoiler_pairs: number; seed: number }; feature_names: string[]; note?: string; adversarial_benchmark_20?: Record<string, AdversarialScore>; transformer_test_split?: { status: string; accuracy?: number; f1?: number; roc_auc?: number; model?: string }; }
export interface BatchRow { headline: string; source: string; risk_score: number; verdict: string; probability: number; tactic: string; subscores: Subscores; scan_id?: number; }
export interface BatchResult { stats: { count: number; mean_risk: number; clickbait: number; borderline: number; legitimate: number; worst: BatchRow[] }; rows: BatchRow[]; scored_csv: string; }
export interface SpoilerExample { headline: string; body: string; spoiler_type: string; spoiler_answer: string; }

export type CollectionName = "Watch Later" | "Flagged Bait" | "Research Corpus" | "Verified Good";

export interface HealthResponse {
  status: string;
  service: string;
  time: number;
  model_profile?: "full" | "lite";
  server_llm_enabled?: boolean;
  auth_enabled?: boolean;
  configured_providers?: string[];
  active_provider?: string | null;
  active_model?: string | null;
}

export interface ChannelVideoItem {
  id: number;
  headline: string;
  source: string;
  risk_score: number;
  verdict: string;
  ai_slop_score_10: number | null;
  evidence_status: string | null;
  created_at: string;
}

export interface ChannelSummaryItem {
  channel_name: string;
  channel_url: string | null;
  videos_scanned: number;
  avg_risk_score: number;
  clickbait_count: number;
  clickbait_rate: number;
  avg_slop_score: number | null;
  credibility_grade: "A" | "B" | "C" | "D" | "F";
  last_scanned_at: string;
  recent_videos: ChannelVideoItem[];
}

export interface ChannelsSummaryResponse {
  channels: ChannelSummaryItem[];
  total_channels: number;
  total_videos: number;
  grading_formula: string;
}

export interface SavedScanItem {
  id: number | string;
  scan_id: number | null;
  collection: CollectionName;
  headline: string;
  source: string;
  channel: string;
  risk_score: number;
  verdict: string;
  payload: Record<string, unknown>;
  created_at: string;
  sync_mode?: "cloud" | "local";
}

export interface SavedScansResponse {
  items: SavedScanItem[];
  total: number;
}

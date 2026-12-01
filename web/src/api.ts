export type View = 'PLAX' | 'A4C' | 'A2C';
export type Platform = 'high-end' | 'low-end' | 'unknown' | 'dedicated-echo';
export type Point = { x: number; y: number };
export type Annotation = { kind: 'contour' | 'caliper' | 'scale'; points: Point[]; frame: number; mm?: number; origin?: 'manual' | 'research_model_copy' };
export type Frame = { index: number; src: string; original?: string };
export type Motion = { from_frame: number; to_frame: number; mean_displacement: number; curve: number[]; vectors: { x: number; y: number; dx: number; dy: number }[]; scope: string };
export interface Analysis {
  media: { kind: string; width: number; height: number; frame_count: number; sampled_frames: number; fps: number | null; duration_seconds: number | null; sha256?: string };
  quality: { status: string; brightness: number; contrast: number; sharpness: number; dynamic_range: number; frame_variation: number | null; reasons: string[]; scope: string };
  thumbnail: string; warnings: string[]; inference: { status: string; reason?: string; [key: string]: unknown };
  measurements?: Record<string, unknown> & { items?: Measure[]; selected_frame?: number }; source?: string; frames?: Frame[]; motion?: Motion;
}
export type Measure = { kind: 'contour' | 'caliper'; frame: number; area_px2: number | null; length_px: number; area_mm2: number | null; length_mm: number | null };
export interface Case { id: string; title: string; view: View; platform: Platform; analysis: Analysis; annotations: Annotation[]; notes: string; reviewed: boolean; created_at: string; updated_at: string }
export type Units = { length: string; area: string; volume: string };
export type PhaseMeasure = { area: number; myocardium_area: number; atrium_area: number; volume: number; length: number; basal_diameter: number; mid_diameter: number; apical_diameter: number; max_diameter: number; diameters: number[]; walls: number[][]; chords: Point[][]; axis: Point[]; outlines: { lv: Point[]; epi: Point[]; la: Point[] } };
export type Segment = { wall: string; level: 'basal' | 'mid' | 'apical'; radial_shortening_pct: number | null; thickness_ed: number | null; thickness_es: number | null; thickening_pct: number | null };
export type ViewMeasure = { ed: PhaseMeasure; es: PhaseMeasure; ed_frame: number; es_frame: number; segments: Segment[]; ef_single_plane: number | null; fac_pct: number | null; long_axis_shortening_pct: number | null; mid_diameter_shortening_pct: number | null; curve: { index: number; volume: number | null }[] };
export type Quant = { calibrated: boolean; mm_per_pixel: number | null; units: Units; views: Record<string, ViewMeasure>; stills?: Record<string, PhaseMeasure>; volumes?: { edv: number; esv: number; sv: number; method: string }; ef_geometric?: number | null };
export type Keyframe = { view: string; phase: 'ED' | 'ES' | 'STILL'; frame: number; src: string; width: number; height: number };
export type Probability = { probability: number; threshold: number; positive: boolean; zone: 'positive' | 'negative' | 'indeterminate' };
export type Progress = { stage: string; done: number; total: number };
export type Screening = { category: 'reduced' | 'mildly_reduced' | 'preserved' | 'indeterminate'; label: string; label_en: string };
export interface Research {
  status: string; model: string; input_sha256: string; model_sha256: Record<string, string>; ef_model_output_pct: number | null; output_plausible: boolean; warnings: string[];
  frames: Frame[]; contours: Annotation[];
   ef_method?: string | null; screening?: Screening; view_prediction?: { label: View; probability_a4c: number }; segmentation_confidence?: number; ed_frame?: number | null; es_frame?: number | null;
  lv_area_fraction?: number[]; second_view_used?: boolean; domain_notes?: string[]; chords?: Partial<Record<'ed' | 'es', { axis: Point[]; disks: Point[][] }>>;
  view?: View; view_automatic?: boolean; quant?: Quant; keyframes?: Keyframe[]; probabilities?: Record<string, Probability>; ef_by_model?: number[]; ef_estimator?: string; models_used?: number; demo?: { patient?: string; reference_ef?: number } | null;
   clip_outputs?: number[]; sampled_lv_area_px112?: number[];
}
export type ModelState = { available: boolean; name?: string; reason?: string; domain?: string };
export type Health = { database: string; model: ModelState; research_model: ModelState; cardiac_model?: ModelState };
export type Demo = { id: string; file: string; view: View; platform: Platform; reference_ef: number; quality: string; patient: string; poster: string; second?: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function workspace() {
  let id = '';
  try { id = localStorage.getItem('lifes-workspace') ?? ''; } catch {  }
  if (!/^[a-f0-9-]{36}$/.test(id)) {
    id = (window as { __ws?: string }).__ws ?? crypto.randomUUID(); (window as { __ws?: string }).__ws = id;
    try { localStorage.setItem('lifes-workspace', id); } catch {  }
  }
  return id;
}

async function request(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers); headers.set('X-Workspace', workspace());
  if (typeof options.body === 'string') headers.set('Content-Type', 'application/json');
  let response: Response;
  try { response = await fetch(`/api${path}`, { ...options, headers }); }
  catch (error) { if ((error as Error).name === 'AbortError') throw error; throw new ApiError(0, ''); }
  if (!response.ok) {
    let detail = '';
    try { const body = await response.json(); detail = typeof body.detail === 'string' ? body.detail : (body.detail ?? []).map((d: { msg?: string }) => d.msg).join('; '); } catch {  }
    throw new ApiError(response.status, detail);
  }
  return response;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await request(path, options);
  return response.status === 204 ? (undefined as T) : response.json();
}

export async function fetchFile(path: string, fallback: string, signal?: AbortSignal) {
  const response = await request(path, { signal });
  const name = /filename="?([^";]+)"?/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? fallback;
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type });
}

export async function download(id: string, format: 'pdf' | 'csv') {
  const file = await fetchFile(`/cases/${id}/export.${format}`, `LIFES-${id.slice(0, 8)}.${format}`);
  const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function explain(error: unknown, t: (id: string, en: string) => string, translate: (m: string) => string) {
  if (!(error instanceof ApiError)) return translate((error as Error).message);
  const detail = error.message ? translate(error.message) : '';
  const head: Record<number, string> = {
    0: t('Server tidak terhubung. Jalankan LIFES Studio lalu coba lagi.', 'Server unreachable. Start LIFES Studio, then retry.'),
    404: t('Data tidak ditemukan di ruang kerja ini.', 'Not found in this workspace.'),
    413: t('Ukuran melebihi batas 25 MB. Ekspor cine-loop yang lebih pendek.', 'Larger than the 25 MB limit. Export a shorter loop.'),
    422: t('Masukan ditolak.', 'Input rejected.'),
    429: t('Terlalu banyak permintaan. Tunggu satu menit.', 'Too many requests. Wait one minute.'),
    503: t('Model atau runtime tidak tersedia.', 'Model or runtime unavailable.'),
  };
  return `${head[error.status] ?? `HTTP ${error.status}`}${detail ? ` ${detail}` : ''}`;
}

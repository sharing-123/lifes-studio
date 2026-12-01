import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, download, explain, fetchFile, type Analysis, type Annotation, type Case, type Demo, type Frame, type Health, type Platform, type Progress, type Research, type View } from '../api';
import { useText } from '../i18n';
import { useMessage } from '../messages';
import publicSample from '../../public/samples/published-a4c.json';
import { advise, NO_CLINIC, type Clinic } from './advice';

export type Engine = 'cardiac' | 'echonet' | 'lifes';
export type Tool = Annotation['kind'] | 'inspect';
export type Busy = '' | 'analyze' | 'ai' | 'save' | 'fetch';
export const newTitle = () => `LFS-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

const blank = () => ({
  analysis: null as Analysis | null, file: null as File | null, second: null as File | null, research: null as Research | null,
  annotations: [] as Annotation[], position: 0, overlay: false, title: newTitle(), notes: '', reviewed: false, saved: null as string | null, dirty: false, source: 'uploaded_by_user', clinic: NO_CLINIC as Clinic, auto: false,
});
type Exam = ReturnType<typeof blank>;

export function useExam() {
  const t = useText(); const message = useMessage();
  const [exam, setExam] = useState<Exam>(blank);
  const [view, setView] = useState<View>('A4C'); const [platform, setPlatform] = useState<Platform>('unknown');
  const [busy, setBusy] = useState<Busy>(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [cases, setCases] = useState<Case[]>([]); const [health, setHealth] = useState<Health | null>(null); const [demos, setDemos] = useState<Demo[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const pending = useRef(false);
  const token = useRef(0); const controller = useRef<AbortController | null>(null); const saving = useRef(false);
  const latest = useRef(exam); latest.current = exam;

  const fail = useCallback((e: unknown, again?: () => void) => { if ((e as Error).name === 'AbortError') return; setError(explain(e, t, message)); setRetry(() => again ?? null); }, [t, message]);
  const refresh = useCallback(() => api<{ items: Case[] }>('/cases?limit=100').then((r) => setCases(r.items)), []);
  const connect = useCallback(() => {
    setError('');
    api<Health>('/health').then(setHealth).catch((e) => fail(e, connect));
    refresh().catch((e) => fail(e, connect));
    api<{ items: Demo[] }>('/demo').then((r) => setDemos(r.items)).catch(() => setDemos([]));
  }, [fail, refresh]);
  useEffect(() => { connect(); return () => { token.current++; controller.current?.abort(); }; }, []);

  const begin = (kind: Busy) => { controller.current?.abort(); controller.current = new AbortController(); setBusy(kind); setError(''); setNotice(''); setRetry(null); return { id: ++token.current, signal: controller.current.signal }; };
  const current = (id: number) => id === token.current;

  const reset = useCallback(() => { controller.current?.abort(); token.current++; setBusy(''); setError(''); setNotice(''); setRetry(null); setExam(blank()); }, []);

  const load = useCallback(async (file: File, options: { view?: View; platform?: Platform; source?: string; second?: File | null; label?: string; auto?: boolean } = {}) => {
    if (file.size > 25 * 1024 * 1024 || (options.second?.size ?? 0) > 25 * 1024 * 1024) { setError(t('Berkas melebihi 25 MB. Pilih cine-loop yang lebih pendek.', 'File exceeds 25 MB. Choose a shorter loop.')); return null; }
    const useView = options.view ?? view, usePlatform = options.platform ?? platform;
    if (options.view) setView(options.view); if (options.platform) setPlatform(options.platform);
    const previous = latest.current; const job = begin('analyze');
    setExam({ ...blank(), file, second: options.second ?? null });
    pending.current = !!options.auto;
    const body = new FormData(); body.set('file', file); body.set('view', useView); body.set('platform', usePlatform);
    try {
      const analysis = await api<Analysis>('/analyze', { method: 'POST', body, signal: job.signal });
      if (!current(job.id)) return null;
      const published = analysis.media.sha256 === publicSample.sha256;
      const source = published ? 'published_a4c_cc_by_2' : options.source ?? 'uploaded_by_user';
      const reattach = previous.saved && previous.analysis?.media.sha256 && previous.analysis.media.sha256 === analysis.media.sha256;
      setExam((e) => ({ ...e, auto: !!options.auto && !options.view, analysis, source, title: reattach ? previous.title : `${options.label ?? ''}${e.title}`.slice(0, 100), ...(reattach ? { saved: previous.saved, annotations: previous.annotations, notes: previous.notes, reviewed: previous.reviewed, clinic: previous.clinic } : {}) }));
      if (reattach) setNotice(t('Berkas cocok: cine-loop ditautkan kembali ke kasus tersimpan.', 'Matching media reattached to the saved examination.'));
      return analysis;
    } catch (e) { if (current(job.id)) { setExam((x) => ({ ...x, file: null })); fail(e, () => load(file, options)); } return null; }
    finally { if (current(job.id)) setBusy(''); }
  }, [view, platform, t, fail]);

  const runAi = useCallback(async (engine: Engine, ack: boolean) => {
    const { file, second, analysis } = latest.current; if (!file || !analysis) return;
    const job = begin('ai');
    const body = new FormData(); body.set('file', file); body.set('view', engine === 'cardiac' && latest.current.auto ? 'auto' : view); body.set('platform', platform);
    if (engine !== 'lifes') body.set('research_ack', String(ack));
    if (engine === 'cardiac' && second) body.set('second', second);
    const path = engine === 'cardiac' ? '/research/cardiac' : engine === 'echonet' ? '/research/echonet' : '/infer';
    let timer = 0; setProgress(null);
    if (engine === 'cardiac') {
      const ticket = crypto.randomUUID(); body.set('job', ticket);
      const scale = latest.current.annotations.find((a) => a.kind === 'scale' && a.mm);
      if (scale) { const [p, q] = scale.points; const px = Math.hypot((p.x - q.x) * analysis.media.width, (p.y - q.y) * analysis.media.height); if (px > 0) body.set('mm_per_pixel', String(scale.mm! / px)); }
      timer = window.setInterval(() => { api<Progress>(`/progress/${ticket}`).then((state) => { if (current(job.id)) setProgress(state); }).catch(() => {}); }, 350);
    }
    try {
      const result = await api<Research>(path, { method: 'POST', body, signal: job.signal });
      if (!current(job.id) || latest.current.file !== file) return;
      if (result.input_sha256 && analysis.media.sha256 && result.input_sha256 !== analysis.media.sha256) throw new Error(t('Hasil model tidak cocok dengan berkas ini dan dibuang.', 'The model result did not match this file and was discarded.'));
      const originals = new Map(analysis.frames?.map((f) => [f.index, f.src]));
      const research = { ...result, frames: (result.frames ?? []).map((f) => ({ ...f, original: f.original ?? originals.get(f.index) })), contours: (result.contours ?? []).map((c) => ({ ...c, origin: 'research_model_copy' as const })) };
      const ed = research.ed_frame; const start = ed == null ? 0 : Math.max(0, research.frames.findIndex((f) => f.index === ed));
      if (research.view) setView(research.view);
      setExam((e) => ({ ...e, research, overlay: research.frames.length > 0, position: start, dirty: true }));
      setNotice(t('Segmentasi riset siap. Periksa mask pada tiap frame kunci sebelum membaca angka.', 'Research segmentation ready. Check key frames before reading any number.'));
    } catch (e) { if (current(job.id)) fail(e, () => runAi(engine, ack)); }
    finally { window.clearInterval(timer); if (current(job.id)) setBusy(''); }
  }, [view, platform, t, fail]);

  useEffect(() => { if (!pending.current || !exam.analysis || !exam.file || busy) return; pending.current = false; if (health?.cardiac_model?.available) runAi('cardiac', true); }, [exam.analysis, exam.file, busy, health]);

  const frames: Frame[] = useMemo(() => (exam.overlay && exam.research?.frames.length ? exam.research.frames : exam.analysis?.frames ?? []), [exam.overlay, exam.research, exam.analysis]);
  const shown = frames[Math.min(exam.position, Math.max(0, frames.length - 1))];
  const frameIndex = shown?.index ?? Number(exam.analysis?.measurements?.selected_frame ?? 0);

  const seek = useCallback((position: number) => setExam((e) => ({ ...e, position })), []);

  const setOverlay = useCallback((overlay: boolean) => setExam((e) => {
    const from = e.overlay && e.research ? e.research.frames : e.analysis?.frames ?? []; const to = overlay && e.research ? e.research.frames : e.analysis?.frames ?? [];
    const index = from[e.position]?.index ?? 0; let best = 0; to.forEach((f, i) => { if (Math.abs(f.index - index) < Math.abs(to[best].index - index)) best = i; });
    return { ...e, overlay, position: best };
  }), []);
  const jump = useCallback((index: number) => setExam((e) => {
    const inResearch = e.research?.frames.findIndex((f) => f.index === index) ?? -1; const inSource = e.analysis?.frames?.findIndex((f) => f.index === index) ?? -1;
    if (e.overlay && inResearch >= 0) return { ...e, position: inResearch };
    if (inSource >= 0) return { ...e, overlay: false, position: inSource };
    return inResearch >= 0 ? { ...e, overlay: true, position: inResearch } : e;
  }), []);

  const edit = useCallback((patch: Partial<Exam>) => setExam((e) => ({ ...e, ...patch, dirty: true })), []);
  const setClinic = useCallback((clinic: Clinic) => edit({ clinic }), [edit]);
  const copyContour = useCallback(() => {
    const contour = latest.current.research?.contours.find((c) => c.frame === frameIndex);
    if (!contour) return false;
    edit({ annotations: [...latest.current.annotations, structuredClone(contour)] }); return true;
  }, [frameIndex, edit]);

  const save = useCallback(async () => {
    const e = latest.current; if (!e.analysis || saving.current) return; saving.current = true; setBusy('save'); setError(''); setRetry(null);
    const id = token.current;
    try {
      const { frames: _f, motion: _m, ...analysis } = e.analysis;
      const picture = shown ? (e.overlay ? shown.src : shown.original ?? shown.src) : analysis.thumbnail;
      let inference = analysis.inference;
      if (e.research) { const { frames: _a, contours: _b, chords: _c, lv_area_fraction: _d, keyframes: _k, ...summary } = e.research; inference = summary as unknown as Analysis['inference']; }
      const stored = inference as unknown as Research;
      if (stored.quant && stored.screening) inference = { ...inference, clinic: e.clinic, recommendation: advise(stored.screening.category, stored.output_plausible ? stored.ef_model_output_pct : null, e.clinic, t) };
      const body = {
        title: e.title.trim() || newTitle(), view, platform, annotations: e.annotations, notes: e.notes, reviewed: e.reviewed,
        analysis: { ...analysis, inference, thumbnail: picture, source: e.source, measurements: { selected_frame: frameIndex, preview_kind: analysis.media.kind === 'video' || analysis.media.frame_count > 1 ? (e.overlay ? 'research_model_overlay' : 'original_frame') : e.overlay ? 'research_model_overlay' : 'image_preview' } },
      };
      const record = await api<Case>(e.saved ? `/cases/${e.saved}` : '/cases', { method: e.saved ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      if (id === token.current) { setExam((x) => ({ ...x, saved: record.id, dirty: false, analysis: x.analysis && { ...x.analysis, measurements: record.analysis.measurements } })); setNotice(t('Tersimpan. Ukuran dihitung ulang oleh server.', 'Saved. Measurements were recomputed by the server.')); }
      await refresh();
      return record.id;
    } catch (err) { fail(err, () => save()); }
    finally { saving.current = false; setBusy(''); }
    return null;
  }, [view, platform, frameIndex, shown, t, fail, refresh]);

  const open = useCallback(async (item: Case) => {
    const job = begin('fetch');
    try {
      const record = await api<Case>(`/cases/${item.id}`, { signal: job.signal }); if (!current(job.id)) return;
      setView(record.view); setPlatform(record.platform);
      setExam({ ...blank(), analysis: record.analysis, annotations: record.annotations, title: record.title, notes: record.notes, reviewed: record.reviewed, saved: record.id, clinic: (record.analysis.inference?.clinic as Clinic | undefined) ?? NO_CLINIC, source: record.analysis.source ?? 'uploaded_by_user' });
      setNotice(t('Kasus dibuka. Video asli tidak disimpan: unggah ulang berkas yang sama untuk meninjau cine-loop.', 'Case opened. The source video is not stored: re-upload the same file to review its cine loop.'));
    } catch (e) { if (current(job.id)) fail(e, () => open(item)); }
    finally { if (current(job.id)) setBusy(''); }
  }, [t, fail]);

  const remove = useCallback(async (id: string) => { await api(`/cases/${id}`, { method: 'DELETE' }); if (latest.current.saved === id) reset(); await refresh(); }, [refresh, reset]);
  const exportCase = useCallback(async (format: 'pdf' | 'csv') => { const id = latest.current.saved; if (!id) return; try { await download(id, format); setNotice(t('Laporan diunduh dari versi tersimpan.', 'Report downloaded from the saved version.')); } catch (e) { fail(e, () => exportCase(format)); } }, [t, fail]);

  const savePdf = useCallback(async () => { const id = latest.current.saved && !latest.current.dirty ? latest.current.saved : await save(); if (!id) return; try { await download(id, 'pdf'); setNotice(t('Kasus tersimpan dan PDF diunduh.', 'Saved and PDF downloaded.')); } catch (e) { fail(e, () => savePdf()); } }, [save, t, fail]);

  const fromUrl = useCallback(async (kind: 'published' | 'synthetic' | Demo, auto = false) => {
    const job = begin('fetch');
    try {
      if (kind === 'published') {
        const response = await fetch('/samples/published-a4c.avi', { signal: job.signal }); if (!response.ok) throw new Error('Sample unavailable');
        const file = new File([await response.blob()], 'published-a4c.avi', { type: 'video/x-msvideo' }); if (current(job.id)) await load(file, { view: 'A4C', platform: 'dedicated-echo', label: 'DEMO-PUB-', auto });
      } else if (kind === 'synthetic') {
        const file = await fetchFile('/sample', 'LIFES-synthetic-phantom.avi', job.signal); if (current(job.id)) await load(file, { source: 'synthetic_phantom', platform: 'unknown', label: 'DEMO-SYN-' });
      } else {
        const file = await fetchFile(`/demo/${kind.id}`, kind.file, job.signal);
        const second = kind.second ? await fetchFile(`/demo/${kind.second}`, `${kind.second}.avi`, job.signal) : null;
        if (current(job.id)) await load(file, { view: kind.view, platform: kind.platform, source: 'camus_public_demo', second, label: `DEMO-${kind.patient}-`, auto });
      }
    } catch (e) { if ((e as Error).name !== 'AbortError') { setBusy(''); fail(e, () => fromUrl(kind, auto)); } }
  }, [load, fail]);

  return { ...exam, view, setView, platform, setPlatform, busy, error, setError, notice, setNotice, retry, progress, setClinic, savePdf, cases, health, demos, frames, shown, frameIndex, load, runAi, seek, setOverlay, jump, edit, copyContour, save, open, remove, exportCase, fromUrl, reset, connect };
}
export type ExamStore = ReturnType<typeof useExam>;

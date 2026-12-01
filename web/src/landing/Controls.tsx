import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowRight, Upload, PlayCircle } from 'lucide-react';
import { useText } from '../i18n';
import type { Engine } from '../world/engine';
import type { PartId } from '../world/atlas';
import { evaluate, type ChapterId, type LayerId, type Mode, type Ui, type ViewId } from '../world/state';
import { PARTS, PICKABLE } from './content';
import { Cine } from './Cine';
import { toAtlas } from './ScrollCue';

export interface ControlProps { id: ChapterId; ui: Ui; patch: (p: Partial<Ui>) => void; engine: Engine | null; active: boolean; index: number }

function useScrollValue(index: number, key: 'explode' | 'cut' | 'periOpen', active: boolean, output: React.RefObject<HTMLInputElement | null>, overridden: boolean) {
  useEffect(() => {
    if (!active || overridden) return;
    const read = () => {
      const sections = [...document.querySelectorAll<HTMLElement>('.chapter')].map((el) => ({ top: el.offsetTop, height: el.offsetHeight }));
      const input = output.current; if (!input || !sections[index]) return;
      input.value = String(Math.round(evaluate(sections, scrollY, innerHeight).key[key] * 100));
      input.style.setProperty('--fill', `${input.value}%`);
    };
    read(); addEventListener('scroll', read, { passive: true }); return () => removeEventListener('scroll', read);
  }, [index, key, active, overridden, output]);
}

function Slider({ label, value, scrollKey, index, active, onChange }: { label: string; value: number | null; scrollKey: 'explode' | 'cut' | 'periOpen'; index: number; active: boolean; onChange: (v: number) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useScrollValue(index, scrollKey, active, ref, value !== null);
  useEffect(() => { if (value !== null && ref.current) { ref.current.value = String(Math.round(value * 100)); ref.current.style.setProperty('--fill', `${ref.current.value}%`); } }, [value]);
  return <label className="slider"><span>{label}</span><input ref={ref} type="range" min="0" max="100" defaultValue="0" onChange={(e) => { e.target.style.setProperty('--fill', `${e.target.value}%`); onChange(+e.target.value / 100); }} /></label>;
}

function Structures({ ids, ui, patch }: { ids: PartId[]; ui: Ui; patch: ControlProps['patch'] }) {
  const t = useText(); const selected = ui.selected as PartId | null; const info = selected && ids.includes(selected) ? PARTS[selected] : null;
  return <div className="structures">
    <div className="chips" role="group" aria-label={t('Pilih struktur', 'Choose a structure')}>{ids.map((id) => <button key={id} aria-pressed={selected === id} onClick={() => patch({ selected: selected === id ? null : id })}>{t(...PARTS[id].name)}</button>)}</div>
    <p className="structure-info" aria-live="polite">{info ? <><strong>{t(...info.name)}</strong>{t(...info.text)}</> : <span>{t('Pilih satu struktur untuk menyorotnya.', 'Pick a structure to highlight it.')}</span>}</p>
  </div>;
}

function Layers({ list, ui, patch }: { list: [LayerId, string][]; ui: Ui; patch: ControlProps['patch'] }) {
  const t = useText();
  return <div className="toggles" role="group" aria-label={t('Tampilkan lapisan', 'Show layers')}>{list.map(([id, label]) => <button key={id} role="switch" aria-checked={!ui.hidden[id]} onClick={() => patch({ hidden: { ...ui.hidden, [id]: !ui.hidden[id] } })}><i />{label}</button>)}</div>;
}

function Modes({ ui, patch }: { ui: Ui; patch: ControlProps['patch'] }) {
  const t = useText();
  const set: Record<Mode, Partial<Ui>> = { surface: { explode: 0, cut: 0 }, cutaway: { explode: 0, cut: 1 }, layers: { explode: 1, cut: 0 } };
  const names: Record<Mode, string> = { surface: t('Permukaan', 'Surface'), cutaway: t('Potongan', 'Cutaway'), layers: t('Terpisah', 'Separated') };
  return <div className="segments" role="group" aria-label={t('Perbandingan tampilan', 'Compare displays')}>{(Object.keys(names) as Mode[]).map((m) => <button key={m} aria-pressed={ui.mode === m} onClick={() => patch(ui.mode === m ? { mode: null, explode: null, cut: null } : { mode: m, ...set[m] })}>{names[m]}</button>)}</div>;
}

function Slice({ engine, active, large }: { engine: Engine | null; active: boolean; large?: boolean }) {
  const t = useText(); const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!engine || !active) return;
    const draw = () => ref.current?.getContext('2d')?.drawImage(engine.usCanvas, 0, 0, 640, 640);
    const off = engine.onSlice(draw); const timer = setTimeout(draw, 350); draw(); return () => { off(); clearTimeout(timer); };
  }, [engine, active]);
  return <figure className={large ? 'slice slice-large' : 'slice'}><canvas ref={ref} width="640" height="640" role="img" aria-label={t('Citra sintetis irisan model pada bidang yang dipilih', 'Synthetic image of the model cut at the selected plane')} /><figcaption>{t('Irisan model, bukan USG pasien', 'Model cut, not a patient scan')}</figcaption></figure>;
}

const VIEWS: Record<ViewId, [string, string, string]> = {
  plax: ['PLAX', 'Sumbu panjang parasternal: apeks, katup mitral, dan jalur keluar aorta dalam satu bidang.', 'Parasternal long axis: apex, mitral valve and aortic outflow in one plane.'],
  a4c: ['A4C', 'Empat ruang apikal: bidang melalui apeks, katup mitral, dan katup trikuspid.', 'Apical four chamber: through the apex, mitral and tricuspid valves.'],
  a2c: ['A2C', 'Dua ruang apikal: bidang diputar pada sumbu panjang hingga jantung kanan keluar dari irisan.', 'Apical two chamber: rotated about the long axis until the right heart leaves the cut.'],
};

export function Controls({ id, ui, patch, engine, active, index }: ControlProps) {
  const t = useText();
  const layerNames: Record<LayerId, string> = { peri: t('Perikardium', 'Pericardium'), walls: t('Ruang', 'Chambers'), valves: t('Katup', 'Valves'), arteries: t('Arteri koroner', 'Coronary arteries'), veins: t('Vena jantung', 'Cardiac veins'), great: t('Pembuluh besar', 'Great vessels') };
  const layers = (...ids: LayerId[]) => <Layers ui={ui} patch={patch} list={ids.map((l) => [l, layerNames[l]])} />;
  const probe = <label className="slider"><span>{t('Putar probe', 'Rotate probe')} <b>{ui.probe}°</b></span><input type="range" min="-30" max="30" value={ui.probe} style={{ ['--fill' as string]: `${((ui.probe + 30) / 60) * 100}%` }} onChange={(e) => patch({ probe: +e.target.value })} /></label>;
  switch (id) {
    case 'hero': return <div className="actions"><a className="cta" href="#/studio">{t('Buka pemeriksaan', 'Open the workbench')}<ArrowRight size={18} /></a><button type="button" className="ghost hero-explore" onClick={toAtlas}>{t('Lihat atlas 3D', 'See the 3D atlas')}<ArrowDown size={17} /></button><p className="fine">{t('Untuk penelitian. Belum divalidasi untuk diagnosis klinis.', 'For research. Not validated for clinical diagnosis.')}</p></div>;
    case 'surface': return <>{layers('walls', 'great', 'arteries', 'veins')}<Structures ids={['lv', 'ra', 'aorta', 'pulm_a', 'cava', 'cor_r']} ui={ui} patch={patch} /></>;
    case 'pericardium': return <><Slider label={t('Bukaan selubung', 'Sac opening')} value={ui.open} scrollKey="periOpen" index={index} active={active} onChange={(open) => patch({ open })} />{layers('peri', 'great', 'arteries')}</>;
    case 'chambers': return <><Modes ui={ui} patch={patch} /><Slider label={t('Jarak pemisahan', 'Separation')} value={ui.explode} scrollKey="explode" index={index} active={active} onChange={(explode) => patch({ explode, mode: null })} /><Structures ids={PICKABLE.chambers!.slice(0, 5)} ui={ui} patch={patch} /></>;
    case 'layers': return <><Slider label={t('Kedalaman potongan', 'Cut depth')} value={ui.cut} scrollKey="cut" index={index} active={active} onChange={(cut) => patch({ cut, mode: null })} /><ul className="legend"><li><i style={{ background: '#d6a45f' }} />{t('Epikardium', 'Epicardium')}</li><li><i style={{ background: '#a83d3e' }} />{t('Miokardium', 'Myocardium')}</li><li><i style={{ background: '#e8a9a0' }} />{t('Endokardium', 'Endocardium')}</li></ul><Modes ui={ui} patch={patch} /></>;
    case 'inside': return <><Structures ids={PICKABLE.inside!} ui={ui} patch={patch} />{layers('walls', 'valves')}</>;
    case 'vessels': return <>{layers('arteries', 'veins', 'great')}<Structures ids={['cor_l', 'cor_r', 'veins', 'pulm_v']} ui={ui} patch={patch} /></>;
    case 'ultrasound': return <div className="us-controls">{probe}<Slice engine={engine} active={active} /></div>;
    case 'views': return <><div className="segments views" role="group" aria-label={t('Pandangan pemeriksaan', 'Examination view')}>{(Object.keys(VIEWS) as ViewId[]).map((v) => <button key={v} aria-pressed={ui.view === v} onClick={() => patch({ view: v, probe: 0 })}>{VIEWS[v][0]}</button>)}</div><p className="view-text" aria-live="polite">{t(VIEWS[ui.view][1], VIEWS[ui.view][2])}</p><div className="us-controls"><Slice engine={engine} active={active} large />{probe}</div></>;
    case 'cine': return <Cine active={active} />;
    case 'assemble': return <div className="actions"><a className="cta" href="#/studio">{t('Buka pemeriksaan', 'Open the workbench')}<ArrowRight size={18} /></a></div>;
    case 'enter': return <div className="actions enter-actions"><a className="cta" href="#/studio">{t('Buka pemeriksaan', 'Open the workbench')}<ArrowRight size={18} /></a><a className="ghost" href="#/studio?mulai=unggah"><Upload size={17} />{t('Unggah video', 'Upload a video')}</a><a className="ghost" href="#/studio?mulai=contoh"><PlayCircle size={17} />{t('Coba contoh publik', 'Try the public sample')}</a><p className="fine">{t('Unggah hanya rekaman tanpa identitas pasien. Perangkat penelitian.', 'Upload de-identified recordings only. A research tool.')}</p></div>;
  }
}

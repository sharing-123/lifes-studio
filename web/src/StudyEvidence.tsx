import {useContext,useEffect,useState} from 'react';
import {Info} from 'lucide-react';
import {Language,useText} from './i18n';
import {api} from './api';
import {evidenceSources} from './evidence';
import type {Card} from './studio/Validation';

const DIALS:[string,string,string][]=[['accuracy','Akurasi','Accuracy'],['recall','Sensitivitas','Sensitivity'],['specificity','Spesifisitas','Specificity'],['precision','Presisi','Precision'],['f1','F1','F1'],['auroc','AUROC','AUROC']];

export function Evidence(){const t=useText(),{lang}=useContext(Language);
 const [card,setCard]=useState<Card|null>(null),[failed,setFailed]=useState(false),[cutoff,setCutoff]=useState(''),[grey,setGrey]=useState(false);
 useEffect(()=>{api<Card>('/research/model-card').then(setCard).catch(()=>setFailed(true));},[]);
 const num=(v:number,d=1)=>v.toLocaleString(lang==='id'?'id-ID':'en-GB',{minimumFractionDigits:d,maximumFractionDigits:d});
 const chosen=cutoff||card?.primary_cutoff||card?.detection[0]?.cutoff;
 const all=card?.detection.find(d=>d.cutoff===chosen),part=card?.selective?.find(d=>d.cutoff===chosen),shown=grey&&part?part:all;
 const patients=card?.split.cross_validation??card?.split.test;
 const tiles:[string,string][]=card?[
  [t('Dice ventrikel kiri','Left ventricle Dice'),num(card.segmentation.lv.dice.value*100)+'%'],
  [t('Dice miokardium','Myocardium Dice'),num(card.segmentation.myo.dice.value*100)+'%'],
  [t('Dice atrium kiri','Left atrium Dice'),num(card.segmentation.la.dice.value*100)+'%'],
  [t('Akurasi pengenalan pandangan','View recognition accuracy'),num(card.view.accuracy.value*100)+'%'],
  [t('Galat absolut rerata EF (poin)','EF mean absolute error (points)'),num(card.ef.mae.value)],
  [t('Korelasi EF (r)','EF correlation (r)'),num(card.ef.r.value,2)]]:[];
 return <section id="evidence" className="evidence"><div className="evidence-intro"><h2>{t('Model terbuka,','An open model,')}<em>{t('diuji per pasien.','tested by patient.')}</em></h2><div><p>{t('LIFES-CAMUS adalah ansambel jaringan saraf yang membaca pandangan A4C dan A2C, menggambar ventrikel kiri, miokardium, dan atrium kiri, lalu menghitung fraksi ejeksi. Model dilatih dan dievaluasi pada dataset akses terbuka CAMUS.','LIFES-CAMUS is a neural-network ensemble that reads A4C and A2C views, outlines the left ventricle, myocardium and left atrium, then computes ejection fraction. It is trained and evaluated on the open-access CAMUS dataset.')}</p>{card&&<p className="source-note">{patients} {t('pasien','patients')} · {card.split.cross_validation?t('validasi silang 5 lipatan','5-fold cross-validation'):t('set uji terpisah','held-out test set')} · {card.models.length} {t('model ONNX','ONNX models')} · CC BY-NC-SA 4.0</p>}</div></div>
 {!card?<p className="source-note" role="status">{failed?t('Kartu model belum tersedia di server ini.','The model card is not available on this server.'):t('Memuat hasil model…','Loading model results…')}</p>:<>
 {all&&shown&&<div className="evidence-chart"><div className="chart-heading"><h3>{t('Deteksi fraksi ejeksi menurun','Reduced ejection fraction detection')}</h3><div className="switches">
   <div className="segmented" role="group" aria-label={t('Batas EF','EF cutoff')}>{[...card.detection].sort((a,b)=>Number(b.cutoff===card.primary_cutoff)-Number(a.cutoff===card.primary_cutoff)).map(d=><button key={d.cutoff} aria-pressed={d.cutoff===chosen} onClick={()=>setCutoff(d.cutoff)}>EF {d.cutoff}</button>)}</div>
   {card.selective&&<div className="segmented" role="group" aria-label={t('Cakupan','Coverage')}><button aria-pressed={!grey} onClick={()=>setGrey(false)}>{t('Semua pasien','All patients')}</button><button aria-pressed={grey} onClick={()=>setGrey(true)}>{t('Dengan zona abu-abu','With grey zone')}</button></div>}</div></div>
  <ul className="dials">{DIALS.map(([key,id,en])=>{const m=shown.metrics[key];return m&&<li key={key}><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle className="value" cx="60" cy="60" r="52" pathLength="100" strokeDasharray={`${m.value*100} 100`}/></svg><b>{num(m.value*100)}<i>%</i></b><span>{t(id,en)}</span></li>;})}</ul>
  <p className="chart-note">{grey&&part?t(`Hanya ${num(part.coverage*100)}% pasien yang diputuskan model; sisanya dirujuk untuk konfirmasi. Angka ini tidak berlaku untuk semua pasien.`,`The model decides only ${num(part.coverage*100)}% of patients; the rest are referred for confirmation. These figures do not apply to everyone.`):t(`${all.positives} pasien positif dan ${all.negatives} negatif; frame ED/ES berasal dari dataset.`,`${all.positives} positive and ${all.negatives} negative patients; ED/ES frames come from the dataset.`)}</p>
  {!grey&&<div className="model-stage"><figure><svg viewBox="-2 -2 104 104" role="img" aria-label={`ROC EF ${all.cutoff}`}><path className="guides" d="M0 25H100M0 50H100M0 75H100M25 0V100M50 0V100M75 0V100"/><line x1="0" y1="100" x2="100" y2="0"/><polyline points={all.roc.map(([f,s])=>`${f*100},${100-s*100}`).join(' ')}/></svg><figcaption>{t('Kurva ROC: sensitivitas terhadap 1 − spesifisitas','ROC curve: sensitivity against 1 − specificity')}</figcaption></figure>
   <figure><dl className="matrix">{([['tp',t('Positif benar','True positive')],['fp',t('Positif palsu','False positive')],['fn',t('Negatif palsu','False negative')],['tn',t('Negatif benar','True negative')]] as const).map(([k,label])=><div key={k} className={k}><dt>{label}</dt><dd>{all.confusion[k]}</dd></div>)}</dl><figcaption>{t('Matriks kebingungan per pasien','Per-patient confusion matrix')}</figcaption></figure></div>}
 </div>}
 <ul className="tiles">{tiles.map(([label,value])=><li key={label}><b>{value}</b><span>{label}</span></li>)}</ul>
 <div className="evidence-limits"><div><Info size={24}/><h3>{t('Batas yang perlu diketahui','Limits to know')}</h3></div><ul>
  <li>{t('Validasi internal pada satu dataset; belum diuji pada data eksternal.','Internal validation on a single dataset; not yet tested on external data.')}</li>
  {card.previous&&<li>{t('Versi 2 dirancang setelah hasil versi 1 dilihat (analisis post hoc).','Version 2 was designed after the version 1 results were seen (post hoc analysis).')}</li>}
  {card.end_to_end&&<li>{t('Bila frame ED/ES dipilih otomatis seperti di aplikasi, angkanya berbeda; lihat halaman validasi.','With ED/ES frames picked automatically, as in the app, the figures differ; see the validation page.')}</li>}
  <li>{t('Untuk pandangan apikal dari ekokardiografi khusus. USG konveks belum dievaluasi.','For apical views from dedicated echocardiography. Convex ultrasound has not been evaluated.')}</li>
  <li>{t('Riset non-komersial. Bukan alat diagnosis; validasi prospektif masih diperlukan.','Non-commercial research. Not a diagnostic device; prospective validation is still required.')}</li>
 </ul></div></>}
 <div className="evidence-sources"><span>{t('Sumber data dan rujukan','Data sources and references')}</span>{evidenceSources.map(s=><a key={s.href} href={s.href} target="_blank" rel="noreferrer">{s.title}</a>)}<a href="#/studio?mulai=validasi">{t('Validasi lengkap','Full validation')}</a></div></section>;
}

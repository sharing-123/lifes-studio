import type { Screening } from '../api';

export type Clinic = { symptoms: 'unknown' | 'yes' | 'no'; ntprobnp: string };
export type Advice = { tone: 'alert' | 'watch' | 'calm' | 'unknown'; headline: string; steps: string[]; basis: string };
export type Say = (id: string, en: string) => string;
export const NO_CLINIC: Clinic = { symptoms: 'unknown', ntprobnp: '' };

export function advise(category: Screening['category'], ef: number | null, clinic: Clinic, t: Say): Advice {
  const raw = Number(clinic.ntprobnp.replace(',', '.'));
  const bnp = clinic.ntprobnp.trim() && Number.isFinite(raw) && raw >= 0 ? raw : null;
  const symptomatic = clinic.symptoms === 'yes';
  const basis = t(
    'Dasar aturan: pedoman gagal jantung ESC 2021 (McDonagh dkk., Eur Heart J 2021;42:3599–3726, doi:10.1093/eurheartj/ehab368) dan NICE NG106 untuk waktu rujukan menurut NT-proBNP. Ambang NT-proBNP berlaku untuk kondisi non-akut. Saran ini dinilai dokter pemeriksa dan bukan diagnosis otomatis.',
    'Rule basis: ESC 2021 heart failure guideline (McDonagh et al., Eur Heart J 2021;42:3599–3726, doi:10.1093/eurheartj/ehab368) and NICE NG106 for referral timing by NT-proBNP. NT-proBNP thresholds apply to the non-acute setting. The examining doctor judges these suggestions; they are not an automated diagnosis.');
  const emergency = t('Sesak saat istirahat, ortopnea berat, hipotensi, saturasi rendah, nyeri dada, atau sinkop: kirim ke IGD sekarang.', 'Breathlessness at rest, severe orthopnoea, hypotension, low saturation, chest pain or syncope: send to emergency care now.');
  const workup = t('EKG 12 sadapan, darah lengkap, kreatinin dan elektrolit, glukosa/HbA1c, profil lipid, TSH.', '12-lead ECG, full blood count, creatinine and electrolytes, glucose/HbA1c, lipids, TSH.');
  const near = ef != null && [40, 50].some((cut) => Math.abs(ef - cut) <= 5)
    ? [t('Estimasi berada dekat batas keputusan (galat rata-rata sekitar 5 poin): jangan menurunkan prioritas hanya karena angka ini.', 'The estimate is close to a decision cut-off (mean error about 5 points): do not lower priority on this number alone.')] : [];
  if (category === 'indeterminate') return { tone: 'unknown', basis, headline: t('Belum dapat ditentukan dari rekaman ini', 'Cannot be determined from this recording'), steps: [
    t('Ulangi akuisisi A4C dan A2C: apeks terlihat utuh, endokard jelas, minimal satu siklus penuh.', 'Repeat A4C and A2C: full apex in view, clear endocardium, at least one full cycle.'),
    t('Periksa mask pada frame ED dan ES sebelum membaca angka apa pun.', 'Check the masks on ED and ES frames before reading any number.'),
    t('Bila kecurigaan klinis ada, periksa NT-proBNP dan rujuk ekokardiografi formal.', 'With clinical suspicion, measure NT-proBNP and refer for formal echocardiography.'), emergency] };
  if (category === 'reduced' || category === 'mildly_reduced') {
    const timing = bnp != null && bnp > 2000 ? t('Rujuk mendesak: ekokardiografi dan penilaian spesialis jantung dalam 2 minggu (NT-proBNP > 2000).', 'Urgent referral: echocardiography and cardiology review within 2 weeks (NT-proBNP > 2000).')
      : bnp != null && bnp >= 400 ? t('Rujuk: ekokardiografi dan penilaian spesialis jantung dalam 6 minggu (NT-proBNP 400–2000); percepat bila gejala berat.', 'Refer: echocardiography and cardiology review within 6 weeks (NT-proBNP 400–2000); sooner if symptoms are severe.')
        : symptomatic ? t('Rujuk prioritas untuk ekokardiografi formal dan penilaian spesialis jantung.', 'Priority referral for formal echocardiography and cardiology review.')
          : t('Rujuk untuk ekokardiografi formal; disfungsi ventrikel kiri tanpa gejala tetap perlu dikonfirmasi.', 'Refer for formal echocardiography; symptom-free LV dysfunction still needs confirmation.');
    return { tone: category === 'reduced' ? 'alert' : 'watch', basis,
      headline: category === 'reduced' ? t('Sinyal fraksi ejeksi menurun (rentang ≤40%)', 'Reduced ejection fraction signal (≤40% range)') : t('Sinyal fraksi ejeksi sedikit menurun (rentang 41–49%)', 'Mildly reduced ejection fraction signal (41–49% range)'),
      steps: [timing, ...(bnp == null ? [t('Periksa NT-proBNP untuk menentukan urgensi rujukan.', 'Measure NT-proBNP to set referral urgency.')] : []), workup,
        t('Catat gejala dan tanda: sesak saat aktivitas, ortopnea, edema, ronki, JVP; hitung tekanan darah dan irama.', 'Record symptoms and signs: exertional dyspnoea, orthopnoea, oedema, crackles, JVP; check blood pressure and rhythm.'), ...near, emergency] };
  }
  if (symptomatic || (bnp != null && bnp >= 125)) return { tone: 'watch', basis, headline: t('EF tidak menurun, gagal jantung belum tersingkir', 'EF not reduced, heart failure not excluded'), steps: [
    t('Rujuk ekokardiografi formal untuk fungsi diastolik, struktur, dan katup (kemungkinan HFpEF).', 'Refer for formal echocardiography: diastolic function, structure and valves (possible HFpEF).'),
    ...(bnp == null ? [t('Periksa NT-proBNP (<125 pg/mL membuat gagal jantung kronik kurang mungkin).', 'Measure NT-proBNP (<125 pg/mL makes chronic heart failure unlikely).')] : []), workup, ...near, emergency] };
  if (bnp != null) return { tone: 'calm', basis, headline: t('Tidak ada sinyal EF menurun dan NT-proBNP < 125', 'No reduced-EF signal and NT-proBNP < 125'), steps: [
    t('Gagal jantung kronik kurang mungkin; cari penyebab lain bila ada keluhan.', 'Chronic heart failure is unlikely; look for other causes if there are complaints.'),
    t('Kendalikan faktor risiko (tekanan darah, diabetes, merokok, berat badan) dan nilai ulang bila gejala muncul.', 'Manage risk factors (blood pressure, diabetes, smoking, weight) and reassess if symptoms appear.'), ...near] };
  return { tone: 'calm', basis, headline: t('Tidak ada sinyal EF menurun pada estimasi ini', 'No reduced-EF signal in this estimate'), steps: [
    t('Isi gejala dan NT-proBNP: tanpa keduanya, HFpEF tidak dapat dinilai.', 'Enter symptoms and NT-proBNP: without them HFpEF cannot be assessed.'),
    t('Kendalikan faktor risiko dan nilai ulang bila gejala muncul.', 'Manage risk factors and reassess if symptoms appear.'), ...near] };
}

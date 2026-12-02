import type { PartId } from '../world/atlas';
import type { ChapterId } from '../world/state';

type Two = [string, string];
export interface Chapter { id: ChapterId; name: Two; title: Two; em: Two; body: Two; note?: Two; side: 'left' | 'right' | 'center' }

export const CHAPTERS: Chapter[] = [
  { id: 'hero', side: 'left', name: ['Atlas', 'Atlas'], title: ['Jantung,', 'The heart,'], em: ['lapis demi lapis.', 'layer by layer.'], body: ['Perangkat lunak riset terbuka untuk segmentasi ventrikel kiri dan fraksi ejeksi dari ekokardiografi apikal. Mulai dari anatomi 3D, berakhir di ruang periksa.', 'Open research software for left ventricular segmentation and ejection fraction from apical echocardiography. From 3D anatomy to the examination room.'] },
  { id: 'surface', side: 'right', name: ['Permukaan', 'Surface'], title: ['Permukaan yang', 'A surface that'], em: ['memberi arah.', 'gives direction.'], body: ['Pembuluh besar, atrium, apeks, dan alur koroner menentukan orientasi. Seret untuk memutar, pilih nama untuk membaca strukturnya.', 'Great vessels, atria, apex and coronary grooves set the orientation. Drag to turn, pick a name to read about the structure.'] },
  { id: 'pericardium', side: 'left', name: ['Perikardium', 'Pericardium'], title: ['Selubung yang', 'The sac,'], em: ['terbuka.', 'opening.'], body: ['Perikardium membungkus jantung dalam kantung berlapis. Gulir atau geser untuk membuka kelima lembarnya.', 'The pericardium holds the heart in a layered sac. Scroll or slide to open its five leaves.'], note: ['Selubung ini geometri ilustratif yang dihitung dari bentuk jantung; aset anatomi tidak memuat perikardium.', 'This sac is illustrative geometry computed from the heart shape; the anatomical source has no pericardium.'] },
  { id: 'chambers', side: 'right', name: ['Empat ruang', 'Four chambers'], title: ['Empat ruang,', 'Four chambers,'], em: ['satu poros.', 'one axis.'], body: ['Setiap bagian bergerak pada sumbu tetap, lalu kembali tepat ke tempatnya.', 'Each part travels along a fixed axis, then returns exactly where it belongs.'] },
  { id: 'layers', side: 'left', name: ['Dinding', 'Walls'], title: ['Dinding, dibaca', 'Walls, read'], em: ['berlapis.', 'in layers.'], body: ['Epikardium di luar, miokardium sebagai tebal dinding, endokardium melapisi rongga.', 'Epicardium outside, myocardium as the thickness, endocardium lining the cavity.'], note: ['Model sumber tidak memisahkan lapisan. Lapis luar dan dalam digambar dengan jarak yang diperbesar.', 'The source model does not separate layers. Outer and inner layers are drawn with exaggerated spacing.'] },
  { id: 'inside', side: 'right', name: ['Bagian dalam', 'Interior'], title: ['Pintu-pintu', 'The doors'], em: ['di dalam.', 'within.'], body: ['Dinding menjadi bening. Tampak empat katup, otot papiler, dan tali yang menahan daun katup.', 'The walls turn clear: four valves, the papillary muscles, and the cords that hold the leaflets.'], note: ['Katup dan otot papiler berasal dari model. Chordae tendineae digambar skematis.', 'Valves and papillary muscles come from the model. Chordae tendineae are drawn schematically.'] },
  { id: 'vessels', side: 'left', name: ['Aliran', 'Flow'], title: ['Darah', 'Blood has'], em: ['punya arah.', 'a direction.'], body: ['Arteri koroner berpangkal di akar aorta, vena jantung kembali ke atrium kanan. Partikel menelusuri sirkuit kanan, lalu kiri.', 'Coronary arteries start at the aortic root, cardiac veins return to the right atrium. Particles trace the right and left circuits.'], note: ['Animasi ilustratif, bukan simulasi hemodinamika pasien. Biru: rendah oksigen. Merah: kaya oksigen.', 'Illustrative animation, not patient haemodynamics. Blue: low oxygen. Red: oxygen rich.'] },
  { id: 'ultrasound', side: 'right', name: ['USG', 'Ultrasound'], title: ['Gelombang', 'Sound finds'], em: ['menemukan bidang.', 'a plane.'], body: ['Probe konveks datang ke apeks. Bidang pindai membelah model, dan irisan itu digambar ulang sebagai citra.', 'A convex probe arrives at the apex. The scan plane splits the model, and that cut is redrawn as an image.'], note: ['Citra sintetis dari irisan model 3D, bukan USG pasien.', 'Synthetic picture of a cut through the 3D model, not a patient scan.'] },
  { id: 'views', side: 'left', name: ['Tiga pandangan', 'Three views'], title: ['Tiga jendela', 'Three windows'], em: ['pemeriksaan.', 'of examination.'], body: ['Pilih pandangan. Probe, bidang, kamera, dan citra berpindah bersama.', 'Choose a view. Probe, plane, camera and image move together.'], note: ['Bidang dihitung dari apeks dan pusat katup pada model. Skematis, bukan panduan akuisisi.', 'Planes are computed from the model apex and valve centres. Schematic, not an acquisition guide.'] },
  { id: 'cine', side: 'right', name: ['Cine-loop', 'Cine loop'], title: ['Dari anatomi', 'From anatomy'], em: ['ke rekaman nyata.', 'to a real recording.'], body: ['Inilah wujud pandangan empat ruang apikal pada rekaman pengajaran yang dipublikasikan.', 'This is how an apical four-chamber view looks in a published teaching recording.'], note: ['Kasus abnormal pascaperikardiosentesis, ditampilkan sebagai contoh rekaman, bukan hasil analisis.', 'An abnormal case after pericardiocentesis, shown as a sample recording, not an analysis result.'] },
  { id: 'assemble', side: 'left', name: ['Utuh kembali', 'Reassembly'], title: ['Semua kembali', 'Everything'], em: ['ke tempatnya.', 'back in place.'], body: ['Ruang, katup, dan pembuluh menyatu lagi. Gulir ke atas, urutannya berbalik.', 'Chambers, valves and vessels close up again. Scroll back and the sequence reverses.'] },
  { id: 'enter', side: 'center', name: ['Workbench', 'Workbench'], title: ['Satu rekaman.', 'One recording.'], em: ['Mulai dari sini.', 'Start here.'], body: ['Skrining gagal jantung berbantuan AI untuk riset: periksa mutu, segmentasi ventrikel kiri, estimasi EF, koreksi, simpan, ekspor.', 'AI-assisted heart failure screening research: check quality, segment the left ventricle, estimate EF, correct, save, export.'] },
];

export const PARTS: Record<PartId, { name: Two; text: Two }> = {
  lv: { name: ['Ventrikel kiri', 'Left ventricle'], text: ['Memompa darah kaya oksigen ke aorta. Dindingnya paling tebal.', 'Pumps oxygen-rich blood into the aorta. It has the thickest wall.'] },
  rv: { name: ['Ventrikel kanan', 'Right ventricle'], text: ['Memompa darah ke trunkus pulmonalis. Letaknya paling anterior.', 'Pumps blood into the pulmonary trunk. It sits most anteriorly.'] },
  la: { name: ['Atrium kiri', 'Left atrium'], text: ['Menerima darah dari vena pulmonalis. Ruang yang paling posterior.', 'Receives the pulmonary veins. The most posterior chamber.'] },
  ra: { name: ['Atrium kanan', 'Right atrium'], text: ['Menerima vena kava superior, vena kava inferior, dan sinus koronarius.', 'Receives both venae cavae and the coronary sinus.'] },
  septum: { name: ['Septum interventrikular', 'Interventricular septum'], text: ['Sekat berotot yang memisahkan kedua ventrikel.', 'The muscular wall between the two ventricles.'] },
  mv: { name: ['Katup mitral', 'Mitral valve'], text: ['Dua daun katup antara atrium kiri dan ventrikel kiri.', 'Two leaflets between the left atrium and ventricle.'] },
  tv: { name: ['Katup trikuspid', 'Tricuspid valve'], text: ['Pintu antara atrium kanan dan ventrikel kanan.', 'The gate between the right atrium and ventricle.'] },
  av: { name: ['Katup aorta', 'Aortic valve'], text: ['Pintu keluar ventrikel kiri menuju aorta.', 'The outlet of the left ventricle into the aorta.'] },
  pv: { name: ['Katup pulmonal', 'Pulmonary valve'], text: ['Pintu keluar ventrikel kanan menuju paru.', 'The outlet of the right ventricle toward the lungs.'] },
  pap_l: { name: ['Otot papiler kiri', 'Left papillary muscles'], text: ['Menahan daun katup mitral lewat chordae tendineae saat sistol.', 'Anchor the mitral leaflets through the chordae during systole.'] },
  pap_r: { name: ['Otot papiler kanan', 'Right papillary muscles'], text: ['Menahan daun katup trikuspid saat ventrikel kanan berkontraksi.', 'Anchor the tricuspid leaflets as the right ventricle contracts.'] },
  aorta: { name: ['Aorta', 'Aorta'], text: ['Arteri utama tubuh. Arteri koroner bercabang dari pangkalnya.', 'The main artery. The coronary arteries branch from its root.'] },
  pulm_a: { name: ['Arteri pulmonalis', 'Pulmonary arteries'], text: ['Membawa darah rendah oksigen dari ventrikel kanan ke paru.', 'Carry low-oxygen blood from the right ventricle to the lungs.'] },
  pulm_v: { name: ['Vena pulmonalis', 'Pulmonary veins'], text: ['Membawa darah kaya oksigen dari paru ke atrium kiri.', 'Return oxygen-rich blood from the lungs to the left atrium.'] },
  cava: { name: ['Vena kava', 'Venae cavae'], text: ['Mengalirkan darah balik dari tubuh ke atrium kanan.', 'Return blood from the body to the right atrium.'] },
  cor_l: { name: ['Arteri koroner kiri', 'Left coronary artery'], text: ['Memasok sebagian besar ventrikel kiri dan septum bagian depan.', 'Supplies most of the left ventricle and the anterior septum.'] },
  cor_r: { name: ['Arteri koroner kanan', 'Right coronary artery'], text: ['Berjalan di alur atrioventrikular kanan dan memasok jantung kanan.', 'Runs in the right atrioventricular groove and supplies the right heart.'] },
  veins: { name: ['Vena jantung', 'Cardiac veins'], text: ['Mengumpulkan darah dari otot jantung, sebagian besar ke sinus koronarius.', 'Drain the heart muscle, mostly into the coronary sinus.'] },
};

export const PINS: Partial<Record<ChapterId, [PartId, [number, number, number]][]>> = {
  surface: [['aorta', [0, 1, 0.35]], ['pulm_a', [0.7, 0.35, 0.7]], ['cava', [-0.35, 1, 0.1]], ['ra', [-1, 0, 0.7]], ['lv', [0.55, -1, 0.35]], ['cor_r', [-0.5, -0.2, 1]]],
  chambers: [['lv', [1, -0.2, 0.4]], ['rv', [-0.2, -0.4, 1]], ['la', [0.5, 1, 0]], ['ra', [-1, 0.2, 0.3]], ['septum', [0, -0.2, 1]]],
  inside: [['mv', [0.2, 0.3, 1]], ['tv', [-0.5, 0, 1]], ['av', [0, 1, 0.5]], ['pv', [0.5, 1, 0.5]], ['pap_l', [1, -0.4, 0.5]], ['pap_r', [-0.4, -1, 0.5]]],
  vessels: [['cor_l', [0.7, 0, 0.8]], ['cor_r', [-0.7, -0.2, 0.8]], ['veins', [0.8, -0.4, -0.2]], ['aorta', [0, 1, 0.2]], ['pulm_a', [1, 0.4, 0.3]], ['cava', [-0.4, 1, 0]]],
};

export const PICKABLE: Partial<Record<ChapterId, PartId[]>> = {
  surface: ['lv', 'rv', 'la', 'ra', 'aorta', 'pulm_a', 'pulm_v', 'cava', 'cor_l', 'cor_r', 'veins'],
  chambers: ['lv', 'rv', 'la', 'ra', 'septum', 'mv', 'tv', 'av', 'pv'],
  inside: ['mv', 'tv', 'av', 'pv', 'pap_l', 'pap_r'],
  vessels: ['cor_l', 'cor_r', 'veins', 'aorta', 'pulm_a', 'pulm_v', 'cava'],
  assemble: ['lv', 'rv', 'la', 'ra', 'aorta', 'pulm_a', 'cava', 'cor_l', 'cor_r', 'veins'],
};

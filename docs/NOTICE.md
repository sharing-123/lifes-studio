# Assets, dependencies, and provenance

The probe, acoustic plane, pericardial sac, chordae, outer and inner wall shells, flow particles, plinth, phantom video generator, frontend, and application API were authored for this project. They are illustrations, not patient anatomy. The two WebP posters are captures of the application scene.

## Anatomical models

`web/src/assets/heart-atlas.glb` derives from the **Human Reference Atlas** 3D reference organs of the HuBMAP consortium, Visible Human Male, version 1.3: [heart](https://purl.humanatlas.io/ref-organ/heart-male) (`3d-vh-m-heart.glb`, SHA-256 `ea56d491966a2fe35c4d437ca9f984c288eb4b3bd53b42e098fd1dea543cd749`) and [blood vasculature](https://purl.humanatlas.io/ref-organ/blood-vasculature-male) (`3d-vh-m-blood-vasculature.glb`, SHA-256 `3a9fe60549769f3a27c15a0901a055e7c4fd3a9f4a37f39a77f5047f0166d4c3`). License [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), as stated in the HRA metadata retrieved 30 November 2026. Changes: cardiac structures selected, long vessels cropped, meshes welded, Taubin smoothed, simplified, rescaled, per-vertex distance added for illustrative flow, meshopt compressed, new materials. No endorsement is implied.

`web/src/assets/cine-a4c.webp` is a 64-frame sprite of the CC BY 2.0 teaching video described below.

The bundled `web/public/samples/published-a4c.avi` derives from **Tomaž Marš, Helena Mikolavčič, Barbara Salobir, and Matej Podbregar (2010)**, “Echocardiography of isolated subacute left heart tamponade in a patient with cor pulmonale and circumferential pericardial effusion,” *Cardiovascular Ultrasound* 8:27, **Additional file 4**, DOI [10.1186/1476-7120-8-27](https://doi.org/10.1186/1476-7120-8-27). It is used under [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). The article states consent for publication of the case and accompanying images. Changes: publisher video transcode cropped to the acoustic sector, padded to 300×300, converted to MJPEG AVI. All 476 frames and 25 fps retained. Original chamber labels remain. No endorsement by the authors is implied. Attribution must accompany redistribution of this derivative. Full details and SHA-256 are in the sample JSON.

The optional **EchoNet-Dynamic** weights are downloaded from the authors' [official v1.0.0 release](https://github.com/echonet/dynamic/releases/tag/v1.0.0). They are held in ignored `work/models/echonet/`, not bundled in source archives or Docker images. Both the repository's MIT `LICENSE` and legacy restrictive `LICENSE.txt` are retained by the installer. The conflicting notices require clarification before redistribution or commercial use. This installation is restricted to local academic research; it does not claim medical approval or replace LIFES. The EchoNet dataset itself has a separate research agreement and is not copied into the app. Cite Ouyang et al., Nature (2020), DOI [10.1038/s41586-020-2145-8](https://doi.org/10.1038/s41586-020-2145-8).

External code evaluated but not installed or bundled: [EchoPrime](https://github.com/echonet/EchoPrime), academic license with transfer restrictions; [PanEcho](https://github.com/CarDS-Yale/PanEcho), AGPLv3 code and CC BY-NC-SA 4.0 weights. Their results are not presented as results of this application.

Dependencies retain their licenses: React, Vite, TypeScript, Three.js, Lenis, FastAPI, SQLAlchemy, Pillow and ONNX Runtime (MIT or respective permissive notices); OpenCV (Apache 2.0); PyTorch/Torchvision (BSD-style); ReportLab (BSD); Lucide icons (ISC); Bodoni Moda and Hanken Grotesk fonts (OFL), meshoptimizer and glTF-Transform (MIT, build time). GSAP is distributed under its own standard license. Consult installed package notices for exact terms.


## CAMUS dataset, research cardiac model and demo recordings

- S. Leclerc, E. Smistad, J. Pedrosa, A. Østvik, et al. "Deep Learning for Segmentation Using an Open Large-Scale Dataset in 2D Echocardiography". IEEE Transactions on Medical Imaging 2019;38(9):2198-2210. https://doi.org/10.1109/TMI.2019.2900516
- Licence: **CC BY-NC-SA 4.0**, non-commercial research. Obtained from the mirror https://huggingface.co/datasets/miyuki17/CAMUS_public (the original Creatis server was too slow). The licence file shipped with the data is kept at `work/models/camus/demo/LICENSE_TERMS.md`.
- The ONNX ensemble in `work/models/camus/` and the demo loops in `work/models/camus/demo/` (six official test patients, converted to AVI) are derivatives of CAMUS and carry the same non-commercial terms. They are not committed to Git and are not for commercial or clinical use. Publication and any public deployment must keep this attribution.
- Segmentation backbones: `segmentation-models-pytorch` U-Net with ImageNet-pretrained ResNet-18, ResNet-34 and EfficientNet-B0 encoders.
- The CAMUS research ensemble is a separate research model and is not for clinical use.

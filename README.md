<p align="center">
  <img src="docs/banner.svg" width="100%" alt="LIFES Studio, open echocardiography research software">
</p>

<p align="center">
  <a href="https://colab.research.google.com/github/sharing-123/lifes-studio/blob/main/notebooks/lifes_camus_analysis.ipynb"><img src="https://img.shields.io/badge/Open_in-Google_Colab-c9a052?style=for-the-badge&labelColor=0d090c" alt="Open the analysis notebook in Google Colab"></a>
  <a href="#results"><img src="https://img.shields.io/badge/Cross_validation-500_patients-8f6a2a?style=for-the-badge&labelColor=0d090c" alt="Cross validation on 500 patients"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Code-MIT-5c1620?style=for-the-badge&labelColor=0d090c" alt="Code released under the MIT licence"></a>
  <a href="docs/NOTICE.md"><img src="https://img.shields.io/badge/Model_results-CC_BY--NC--SA_4.0-3a2a2e?style=for-the-badge&labelColor=0d090c" alt="Model results under CC BY NC SA 4.0"></a>
</p>

<h1 align="center">LIFES Studio</h1>

<p align="center"><em>Open research software for left ventricular segmentation, ejection fraction estimation and annotated reporting from apical echocardiography</em></p>

<p align="center">Lies Dina Liastuti<sup>1,2,3</sup> (corresponding author), Muhammad Allam Rafi<sup>1</sup> and Averina Geffanie Suwana<sup>1,2</sup></p>

<p align="center"><sub>Lies Dina Liastuti and Averina Geffanie Suwana contributed equally to this work.</sub></p>

<p align="center"><sub>
<sup>1</sup> Faculty of Medicine, Universitas Indonesia, Jakarta, Indonesia<br>
<sup>2</sup> Department of Cardiology and Vascular Medicine, Faculty of Medicine, Universitas Indonesia, National Cardiovascular Center Harapan Kita, Jakarta, Indonesia<br>
<sup>3</sup> Division of Cardiology, Department of Internal Medicine, Cipto Mangunkusumo National Referral Hospital, Jakarta, Indonesia
</sub></p>

<p align="center"><sub>Correspondence to Lies Dina Liastuti, MD, PhD, at <a href="mailto:liesdinaliastuti@gmail.com">liesdinaliastuti@gmail.com</a></sub></p>

<div align="center">

| Author | ORCID | Email |
|:---:|:---:|:---:|
| Lies Dina Liastuti | [0000-0002-0489-3665](https://orcid.org/0000-0002-0489-3665) | [liesdinaliastuti@gmail.com](mailto:liesdinaliastuti@gmail.com) |
| Muhammad Allam Rafi | [0009-0000-3771-4486](https://orcid.org/0009-0000-3771-4486) | [rafiallam865@gmail.com](mailto:rafiallam865@gmail.com) |
| Averina Geffanie Suwana | [0000-0002-8514-7196](https://orcid.org/0000-0002-8514-7196) | [averinasuwana8@gmail.com](mailto:averinasuwana8@gmail.com) |

</div>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

<p align="center"><img src="docs/figures/atlas-journey.webp" width="100%" alt="Animated journey through the three dimensional heart atlas"></p>
<p align="center"><sub><em>Figure 1. The scroll driven three dimensional heart atlas that opens the application.</em></sub></p>

## Abstract

Left ventricular ejection fraction guides the first assessment of heart failure, but manual tracing is slow and depends on the reader. We built LIFES Studio, an open research application that reads apical four chamber and two chamber echocardiograms, outlines the left ventricular cavity, myocardium and left atrium, estimates ejection fraction and returns an annotated report.

The models were developed on the public CAMUS collection of 500 patients. Two U-Net encoders were evaluated by five fold cross validation at patient level, and a second stage fitted inside the training folds estimated ejection fraction and the probability of reduced function.

The Dice coefficient was 94.1 percent for the ventricular cavity, 88.3 percent for the myocardium and 90.8 percent for the left atrium. The mean absolute error of ejection fraction was 4.5 points with a correlation of 0.87. For ejection fraction below 50 percent, accuracy was 85.0 percent, sensitivity 83.9 percent, specificity 87.1 percent and the area under the receiver operating characteristic curve 0.916.

Automated tracing and measurement from apical views are feasible in an open and inspectable pipeline. The evaluation is a post hoc internal analysis of one dataset, and the software is not a medical device.

<p align="center"><sub>Keywords. Echocardiography, left ventricular ejection fraction, image segmentation, deep learning, heart failure</sub></p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Inside the studio

<p align="center"><img src="docs/figures/hero.jpg" width="100%" alt="Opening page with a three dimensional heart"></p>
<p align="center"><sub><em>Figure 2. Opening scene of the atlas.</em></sub></p>

<table>
<tr>
<td width="50%"><img src="docs/figures/atlas-circulation.jpg" alt="Coronary circulation chapter"></td>
<td width="50%"><img src="docs/figures/atlas-ultrasound.jpg" alt="Ultrasound plane chapter"></td>
</tr>
<tr>
<td align="center"><sub><em>Coronary and great vessel chapter</em></sub></td>
<td align="center"><sub><em>Ultrasound plane chapter</em></sub></td>
</tr>
</table>

<p align="center"><img src="docs/figures/studio-start.jpg" width="100%" alt="Examination room with example recordings"></p>
<p align="center"><sub><em>Figure 3. The examination room, where one example or one upload starts the whole analysis.</em></sub></p>

<p align="center"><img src="docs/figures/studio-report.jpg" width="100%" alt="Cine loop with traced left ventricle and live volume"></p>
<p align="center"><sub><em>Figure 4. Moving cine loop with the traced cavity and its volume read frame by frame. The image derives from CAMUS (Leclerc et al., 2019, CC BY-NC-SA 4.0).</em></sub></p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## From cine loop to report

<p align="center"><img src="docs/pipeline.svg" width="100%" alt="Five stages from cine loop to report"></p>

Each recording is decoded into frames and passed to the segmentation ensemble, which also recognises the view. End diastole and end systole are chosen from the cavity area, volumes follow from the method of disks (Lang et al., 2015), and the second stage converts the measurements into an ejection fraction and a three way decision that may remain undecided. The result can be saved and exported as PDF or CSV.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Results

Values are percentages with 95 percent patient bootstrap intervals, pooled over 500 held out patients.

<div align="center">

| Measure | EF below 50 (primary) | EF 40 or lower | EF below 45 |
|---|:---:|:---:|:---:|
| Accuracy | 85.0 (81.6 to 88.0) | 82.6 (79.0 to 86.0) | 85.0 (81.8 to 88.0) |
| Sensitivity | 83.9 (79.9 to 87.9) | 81.3 (75.3 to 86.7) | 84.8 (80.1 to 89.3) |
| Specificity | 87.1 (81.9 to 92.0) | 83.3 (79.0 to 87.3) | 85.1 (80.7 to 89.3) |
| Precision | 92.2 (89.1 to 95.2) | 71.6 (65.3 to 77.8) | 83.1 (78.0 to 87.7) |
| Negative predictive value | 74.9 (68.7 to 80.7) | 89.5 (86.1 to 92.9) | 86.7 (82.5 to 90.7) |
| F1 score | 87.8 (84.9 to 90.3) | 76.2 (71.1 to 80.9) | 83.9 (80.1 to 87.3) |
| AUROC | 91.6 (89.0 to 94.0) | 92.2 (89.7 to 94.4) | 93.6 (91.5 to 95.5) |

</div>

<p align="center"><img src="docs/figures/detection.png" width="100%" alt="ROC curves and confusion matrices"></p>
<p align="center"><sub><em>Figure 5. Receiver operating characteristic curves and confusion matrices at the three cut-offs.</em></sub></p>

<p align="center"><img src="docs/figures/agreement.png" width="100%" alt="Scatter plot and Bland and Altman plot"></p>
<p align="center"><sub><em>Figure 6. Agreement between reference and estimated ejection fraction. Limits of agreement run from minus 11.7 to plus 11.6 points.</em></sub></p>

<p align="center"><img src="docs/figures/segmentation.png" width="100%" alt="Segmentation metrics by structure"></p>
<p align="center"><sub><em>Figure 7. Overlap with expert outlines for the three structures.</em></sub></p>

<p align="center"><img src="docs/figures/grey_zone.png" width="100%" alt="Metrics for all patients and decided patients"></p>
<p align="center"><sub><em>Figure 8. Effect of leaving uncertain patients undecided. About one patient in four receives no decision at the primary cut-off.</em></sub></p>

The negative predictive value at the primary cut-off shows that a negative output cannot exclude reduced function. Recordings of poor quality had a larger error (5.7 against 4.2 points). When the application chose the key frames itself, accuracy at the primary cut-off was 83.0 percent and sensitivity 79.5 percent. The goal of at least 85 percent on every metric was not met, and all values are shown as obtained.

The full analysis with its discussion is in [the notebook](notebooks/lifes_camus_analysis.ipynb), which recomputes the main figures from [the released result file](results/model_card_v2.json). The evaluation protocol and its two amendments are in [docs/ML_PROTOCOL.md](docs/ML_PROTOCOL.md).

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Running the application

The interface is written in React and Three.js. The service is FastAPI with onnxruntime and either SQLite or PostgreSQL.

```bash
pip install -r requirements.txt
cd web && npm ci && npm run build && cd ..
python -m uvicorn server.api:app --port 8010
```

Then open `http://127.0.0.1:8010`. A container setup with PostgreSQL starts with `docker compose up --build` after `POSTGRES_PASSWORD` has been set.

The frozen apical four chamber code used in the external evaluation, with the second stage and the SHA-256 list, is in [external_evaluation](external_evaluation). Its weights are in the [a4c-weights-1.0 release](https://github.com/sharing-123/lifes-studio/releases/tag/a4c-weights-1.0) under CC BY-NC-SA 4.0. EchoNet-Dynamic data are not included and must be obtained from their custodian.

Model weights are not stored in this repository. They derive from a dataset with a non-commercial licence and can be reproduced with the training scripts. Without them the atlas and annotation tools work and the cardiac model reports that it is unavailable.

```bash
pip install -r requirements-research.txt segmentation-models-pytorch nibabel onnx
python scripts/ml/fetch_camus.py
python scripts/ml/prepare_all.py
python scripts/ml/train_cv.py
python scripts/ml/eval_cv.py
```

Tests run with `python -m pytest tests` and, inside `web`, with `npm test`. A server installation with automatic HTTPS is described in [docs/DEPLOY.md](docs/DEPLOY.md).

## Repository map

| Folder | Contents |
|---|---|
| `web` | Three dimensional atlas and examination room |
| `server` | Interface, image handling, measurement, reporting and storage |
| `scripts/ml` | Data preparation, training and evaluation |
| `notebooks` | Executed analysis for Google Colab |
| `results` | Aggregate results and paired ejection fraction values |
| `deploy` | Container, reverse proxy and installation scripts |
| `tests` | Automated service tests |

## Limitations

All results come from one public dataset recorded on dedicated echocardiography equipment. Convex and handheld ultrasound, other views, external cohorts and prospective use were not evaluated. Version 2 of the model was designed after the version 1 results were known. The deployed upload pathway uses four of the ten networks and was not scored separately. LIFES Studio is for research and education and must not guide the care of any patient. Do not upload recordings that identify a person.

## Data, licences and attribution

Source code is released under the [MIT licence](LICENSE). The CAMUS derived results, figures and any weights trained from that collection remain under CC BY-NC-SA 4.0 and are limited to non-commercial use. The heart anatomy derives from the Human Reference Atlas under CC BY 4.0, and the public teaching video derives from Marš et al. under CC BY 2.0. Details are in [docs/NOTICE.md](docs/NOTICE.md).

## References

1. Leclerc S, Smistad E, Pedrosa J, et al. Deep learning for segmentation using an open large-scale dataset in 2D echocardiography. IEEE Trans Med Imaging. 2019. [doi](https://doi.org/10.1109/TMI.2019.2900516)
2. Ronneberger O, Fischer P, Brox T. U-Net, convolutional networks for biomedical image segmentation. MICCAI. 2015. [doi](https://doi.org/10.1007/978-3-319-24574-4_28)
3. Lang RM, Badano LP, Mor-Avi V, et al. Recommendations for cardiac chamber quantification by echocardiography in adults. J Am Soc Echocardiogr. 2015. [doi](https://doi.org/10.1016/j.echo.2014.10.003)
4. Marš T, Mikolavčič H, Salobir B, Podbregar M. Echocardiography of isolated subacute left heart tamponade in a patient with cor pulmonale and circumferential pericardial effusion. Cardiovasc Ultrasound. 2010. [doi](https://doi.org/10.1186/1476-7120-8-27)

## Citation

Citation details are provided in [CITATION.cff](CITATION.cff) and through the Cite this repository button.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

<p align="center"><sub>Faculty of Medicine, Universitas Indonesia, Jakarta</sub></p>

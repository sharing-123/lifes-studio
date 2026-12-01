# Pre-specified model evaluation protocol (written before any training, 30 November 2026)

**Data.** CAMUS (Leclerc et al., IEEE TMI 2019, doi:10.1109/TMI.2019.2900516), CC BY-NC-SA 4.0, non-commercial research only. 500 patients, apical two- and four-chamber views, end-diastole (ED) and end-systole (ES) with expert masks of the left-ventricular cavity, myocardium and left atrium, reference LVEF. Dedicated echocardiography (GE Vivid E95); **not** the convex-probe domain of the LIFES manuscript.

**Split.** The dataset authors' patient-level split, unchanged: 400 training, 50 validation, 50 test. All model choices (architecture, epochs, ensemble members, post-processing) use training and validation only. The test patients are scored once with the frozen pipeline. If anything is changed after the test run, it is reported as post hoc.

**Tasks and metrics, all reported whatever their value.**

1. Segmentation per structure (LV cavity, myocardium, left atrium) on test ED and ES frames: Dice, IoU, pixel precision, recall, accuracy; mean over images.
2. View recognition (A2C vs A4C) per image: accuracy, precision, recall, F1, AUROC.
3. LVEF from predicted masks by the biplane method of disks (no calibration needed, EF is a ratio): mean absolute error, bias, limits of agreement, Pearson r against the reference.
4. Reduced LVEF detection per patient at three fixed cut-offs, **≤40%**, **<45%** and **<50%**: accuracy, sensitivity (recall), specificity, precision, F1, AUROC (score = negative predicted EF). Thresholds are the clinical cut-offs themselves; none is tuned on any split.

**Uncertainty.** 95% intervals by 2,000 bootstrap resamples of test patients.

**Target.** The project owner asked for ≥85% on all metrics. This is a goal, not a filter: values below it are reported as obtained.

**Not covered.** Diagnosis of heart failure, convex-probe ultrasound, other views, prospective or external validation, regulatory clearance.

## Amendment 1 (1 December 2026, written after training and validation, before the test patients were scored)

1. **EF scale correction.** The method of disks applied to the experts' own training masks reads on average 8.2 points above the dataset's reference LVEF (400 patients, r = 0.97, area-length gives the same offset). The cause is not identified. A linear mapping `reference = slope × disk EF + intercept` is fitted on **training expert masks only** (separately for biplane, A4C single-plane, A2C single-plane) and applied unchanged to every model output. It uses no model output and no validation or test patient. On the 50 validation patients it moved the model's EF bias from +7.1 to −1.0 points and the mean absolute error from 8.2 to 4.8. This replaces the "no calibration" statement in task 3.
2. **Primary detection endpoint.** LVEF <50% is designated primary (screening for any reduced EF). ≤40% and <45% remain reported in full. This choice was made after seeing validation results.
3. **Secondary end-to-end analysis.** On the same 50 test patients, the pipeline the app runs (every half-sequence frame segmented, end-diastole and end-systole picked automatically from mask area, biplane, same mapping) is scored for EF error and detection. Half sequences start at end-diastole and stop at end-systole, so this is easier than a free-running clip.
4. Ensemble: resnet18 (30 epochs), efficientnet-b0 (24), resnet34 (18), equal weights. No further model change.

## Amendment 2 (1 December 2026, written before any v2 training). Status: post hoc relative to v1

The v1 test result stays on record. The 50 v1 test patients have been seen, so v2 is **not** a second untouched test. v2 is evaluated by patient-level 5-fold cross-validation on all 500 patients.

- **Folds:** 5, stratified by reference EF group (≤40, 40–50, ≥50) and worst image quality of the two views; seed 2026.
- **Segmentation:** U-Net, two encoders (ResNet-18, EfficientNet-B0) per fold, trained on the other four folds on end-diastole, end-systole and one random annotated half-sequence frame per view per epoch; 16 epochs; last-epoch exponential-moving-average weights. The held-out fold is never used for selection or stopping. Predictions for a patient come only from the two models that did not train on that patient.
- **Second stage:** features from those predictions (disk, area-length and single-plane EF, area change, long-axis shortening, volumes, confidence, between-model disagreement). For each outer fold, the EF regressor (ridge or tree ensemble, chosen by inner cross-validation on mean absolute error) and each cut-off classifier are fitted on the other four folds only.
- **Operating threshold:** per cut-off, the probability threshold that maximises min(sensitivity, specificity) in inner cross-validation on the training folds.
- **Reported:** accuracy, sensitivity, specificity, precision, F1, AUROC at ≤40, <45, <50 (primary), pooled over 500 held-out patients with 2,000 patient bootstraps; EF error; segmentation; image-quality subgroups; and the same ED/ES-automatic pipeline.
- **Secondary, three-way output:** probability 0.25–0.75 is called indeterminate (band fixed here, not tuned). Metrics on decided patients are always reported together with the share left indeterminate.
- All results are reported whatever their value. Known limit: second-stage features of training patients come from models that saw the outer fold's images (ordinary stacking).

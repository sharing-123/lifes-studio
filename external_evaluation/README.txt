Code for the training, internal evaluation, external evaluation and post hoc analyses

Python 3.12.10, PyTorch 2.15.0, segmentation_models_pytorch 0.6.0, scikit-learn 1.9.0, numpy 2.5.1, scipy 1.18.0, opencv 5.0.0. Package requirements are in requirements.txt and requirements-research.txt.

scripts/ml/prepare.py and prepare_all.py prepare the CAMUS frames.
scripts/ml/train_cv.py and train.py train the five folds of segmentation networks.
scripts/ml/a4c_pipeline.py, phase0_a4c.py and second_stage.py run the internal apical four chamber evaluation and fit the second stage.
scripts/ml/phase1a_run.py and phase1a_analysis.py run the external evaluation. phase1a_run.py takes the EchoNet-Dynamic archive and a work folder as arguments.
analysis_posthoc.py reproduces the saved results and computes the post hoc analyses. Its four arguments are the record level external output, the CAMUS held out predictions, the saved external results and the output file.
work/phase0/a4c_stacker.json is the frozen second stage with its thresholds.
work/phase0/freeze_manifest.json lists the SHA-256 values recorded before external inference.

CAMUS and EchoNet-Dynamic must be obtained from their custodians. Images, videos and record level outputs are not included. The frozen model weights are published under CC BY-NC-SA 4.0 at https://github.com/sharing-123/lifes-studio/releases/tag/a4c-weights-1.0.

Some docstrings and messages in server/ and scripts/ml/ were written for the research application and refer to a separate earlier manuscript. They do not describe this study. The files are kept unchanged so that their SHA-256 values can be checked. The hash list uses Windows path separators for weight files, and the evaluation was run on Windows.

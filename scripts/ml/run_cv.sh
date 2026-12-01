#!/usr/bin/env bash
# Amendment 2 pipeline: bounded download, then offline preparation, training and evaluation. Safe to re-run.
cd "$(dirname "$0")/../.." || exit 1
TRAIN_PY="${TRAIN_PY:-/c/Users/allam/AppData/Local/xl/Scripts/python.exe}"
# resuming: once the frame cache exists, nothing is downloaded or rebuilt (fully offline)
if [ ! -f work/camus/all.json ]; then
  deadline=$(( $(date +%s) + ${DOWNLOAD_SECONDS:-2400} ))
  until [ "$(date +%s)" -ge "$deadline" ]; do
    timeout $(( deadline - $(date +%s) )) python -u scripts/ml/fetch_camus.py > work/camus/fetch2.log 2>&1 && break
  done
  echo "FETCH done $(date +%T)"
  find work/camus/database_nifti -name '*.part' -delete
  python scripts/ml/prepare_all.py && echo PREPARED || exit 1
fi
export HF_HUB_OFFLINE=1
# up to three attempts: finished folds are skipped, so a crash resumes where it stopped
for attempt in 1 2 3; do
  "$TRAIN_PY" -u scripts/ml/train_cv.py 16 && break
  echo "TRAIN retry after attempt $attempt"
done
echo "TRAIN $(ls work/camus/cv/*.pt | wc -l)/10 $(date +%T)"
[ "$(ls work/camus/cv/*.pt | wc -l)" -eq 10 ] || exit 1
python -W ignore -u scripts/ml/eval_cv.py
echo "EVAL $? $(date +%T)"

import json
import sys
from pathlib import Path

import matplotlib
import numpy as np
from scipy.stats import rankdata

matplotlib.use("Agg")
import matplotlib.pyplot as plt

REPO = Path(__file__).resolve().parents[2]
RAW = REPO / "work" / "phase1a" / "external_raw.jsonl"
OUT = REPO / "work" / "phase1a"
PHASE0 = REPO / "work" / "phase0"
ROUNDS = 2000
LOW, HIGH = 0.25, 0.75
RULES = (("<50", lambda e: e < 50), ("<45", lambda e: e < 45), ("<=40", lambda e: e <= 40))
KEYS = {"<50": "<50%", "<45": "<45%", "<=40": "≤40%"}
RNG = np.random.default_rng(20261202)


def auroc(y, score):
    y = np.asarray(y, bool)
    n1, n0 = y.sum(), (~y).sum()
    if n1 == 0 or n0 == 0:
        return np.nan
    return (rankdata(score)[y].sum() - n1 * (n1 + 1) / 2) / (n1 * n0)


def load():
    rows = [json.loads(line) for line in RAW.read_text().splitlines()]
    ok = [r for r in rows if r["status"] == "ok" and all(r["folds"].get(str(f)) for f in range(5))]
    return rows, ok


def ci(draws):
    draws = np.asarray(draws, float)
    draws = draws[np.isfinite(draws)]
    return [round(float(np.percentile(draws, 2.5)), 4), round(float(np.percentile(draws, 97.5)), 4)]


def boot(function, n):
    index = RNG.integers(0, n, (ROUNDS, n))
    return [function(i) for i in index]


def main() -> None:
    rows, ok = load()
    total = len(rows)
    ef_ref = np.array([r["ef_reference"] for r in ok])
    n = len(ok)
    status = {}
    for r in rows:
        status[r["status"] if r["status"] != "ok" or r in ok else "fold_failed"] = status.get(r["status"] if r["status"] != "ok" or r in ok else "fold_failed", 0) + 1
    ef = np.array([[r["folds"][str(f)]["ef"] for f in range(5)] for r in ok])
    prob, thr = {}, {}
    for name, _ in RULES:
        prob[name] = np.array([[r["folds"][str(f)]["odds"][KEYS[name]]["probability"] for f in range(5)] for r in ok])
        thr[name] = np.array([[r["folds"][str(f)]["odds"][KEYS[name]]["threshold"] for f in range(5)] for r in ok])
    vec = np.array([[r["folds"][str(f)]["vector"] for f in range(5)] for r in ok])
    instability = np.array([r["instability"] if r["instability"] is not None else np.nan for r in ok])
    instability = np.where(np.isnan(instability), np.nanmedian(instability), instability)
    camus = json.loads((PHASE0 / "phase0_results.json").read_text())["automatic_half_sequence"]
    camus_cov = {d["cutoff"].encode("ascii", "replace").decode(): d["coverage"] for d in camus["decided"]}
    oof = json.loads((PHASE0 / "oof_predictions.json").read_text())
    result = {"n_total": total, "n_analysed": n, "status_counts": status}

    labels = {name: rule(ef_ref) for name, rule in RULES}
    positive = {name: prob[name] >= thr[name] for name in labels}
    decided = {name: (prob[name] < LOW) | (prob[name] > HIGH) for name in labels}
    zone_pos = {name: prob[name] > HIGH for name in labels}
    cons_p = {name: prob[name].mean(1) for name in labels}
    cons_t = {name: thr[name].mean(1) for name in labels}
    cons_pred = {name: cons_p[name] >= cons_t[name] for name in labels}
    cons_dec = {name: (cons_p[name] < LOW) | (cons_p[name] > HIGH) for name in labels}
    cons_zone = {name: cons_p[name] > HIGH for name in labels}

    h1 = {}
    for name in labels:
        y = labels[name]
        err_all = (positive[name] != y[:, None]).T.astype(float)
        err_dec = ((zone_pos[name] != y[:, None]) & decided[name]).T.astype(float)
        dec = decided[name].T.astype(float)

        def stat(i, err_all=err_all, err_dec=err_dec, dec=dec):
            a = err_all[:, i].mean(1)
            d = err_dec[:, i].sum(1) / np.maximum(dec[:, i].sum(1), 1)
            return float(np.mean(a - d)), float(np.mean(dec[:, i].mean(1)))

        point = stat(np.arange(n))
        draws = boot(stat, n)
        diff = [d[0] for d in draws]
        cover = [d[1] for d in draws]
        h1[name] = {"error_all": round(float(err_all.mean()), 4), "error_decided": round(float(err_dec.sum() / max(dec.sum(), 1)), 4),
                    "difference": round(point[0], 4), "difference_ci": ci(diff), "coverage": round(point[1], 4), "coverage_ci": ci(cover),
                    "coverage_camus": camus_cov["?40%" if name == "<=40" else name + "%"],
                    "replicate_difference": [round(float(err_all[r].mean() - err_dec[r].sum() / max(dec[r].sum(), 1)), 4) for r in range(5)],
                    "replicate_coverage": [round(float(dec[r].mean()), 4) for r in range(5)]}
    result["H1_H2"] = h1

    table = {}
    for name in labels:
        y = labels[name]

        def metrics(i, name=name, y=y, mask=None):
            yy, pp, ss, mm = y[i], cons_pred[name][i], cons_p[name][i], mask[i] if mask is not None else None
            if mm is not None:
                yy, pp, ss = yy[mm], cons_zone[name][i][mm], ss[mm]
            tp, fp, tn, fn = (yy & pp).sum(), (~yy & pp).sum(), (~yy & ~pp).sum(), (yy & ~pp).sum()
            div = lambda a, b: a / b if b else np.nan
            return {"accuracy": div(tp + tn, len(yy)), "sensitivity": div(tp, tp + fn), "specificity": div(tn, tn + fp), "ppv": div(tp, tp + fp),
                    "npv": div(tn, tn + fn), "f1": div(2 * tp, 2 * tp + fp + fn), "auroc": auroc(yy, ss)}

        block = {}
        for label, mask in (("all", None), ("decided", cons_dec[name])):
            point = metrics(np.arange(n), mask=mask)
            draws = boot(lambda i, mask=mask: metrics(i, mask=mask), n)
            block[label] = {k: {"value": round(float(v), 4), "ci": ci([d[k] for d in draws])} for k, v in point.items()}
            block[label]["n"] = int(n if mask is None else mask.sum())
        block["coverage"] = round(float(cons_dec[name].mean()), 4)
        block["positives"] = int(y.sum())
        table[name] = block
    result["decision_metrics_consensus"] = table

    y50 = labels["<50"]
    miss = cons_pred["<50"] != y50
    spread = ef.std(1)
    signals = {"between_ensemble_ef_sd": spread, "mean_within_ensemble_ef_spread": vec[:, :, 4].mean(1), "low_segmentation_confidence": 1 - vec[:, :, 5].mean(1),
              "lv_area_curve_instability": instability, "probability_uncertainty": 1 - 2 * np.abs(cons_p["<50"] - 0.5)}
    h3 = {}
    for key, s in signals.items():
        point = auroc(miss, s)
        draws = boot(lambda i, s=s: auroc(miss[i], s[i]), n)
        h3[key] = {"auroc": round(float(point), 4), "ci": ci(draws), "lower_above_0.5": bool(ci(draws)[0] > 0.5)}
    result["H3"] = {"n_misclassified": int(miss.sum()), "signals": h3}

    p = cons_p["<50"]
    edges = np.linspace(0, 1, 11)
    which = np.clip(np.digitize(p, edges) - 1, 0, 9)
    ece = lambda pp, yy, w: float(sum((w == b).sum() / len(pp) * abs(pp[w == b].mean() - yy[w == b].mean()) for b in range(10) if (w == b).any()))
    camus_p = np.array([v["odds"]["<50%"]["probability"] for v in oof.values()])
    camus_y = np.array([v["ef_reference"] < 50 for v in oof.values()])
    cw = np.clip(np.digitize(camus_p, edges) - 1, 0, 9)
    ece_draws = boot(lambda i: ece(p[i], y50[i], which[i]), n)
    result["calibration_lt50"] = {"external": {"ece": round(ece(p, y50, which), 4), "ece_ci": ci(ece_draws), "brier": round(float(np.mean((p - y50) ** 2)), 4),
                                               "mean_probability": round(float(p.mean()), 4), "prevalence": round(float(y50.mean()), 4)},
                                  "camus": {"ece": round(ece(camus_p, camus_y, cw), 4), "brier": round(float(np.mean((camus_p - camus_y) ** 2)), 4),
                                            "mean_probability": round(float(camus_p.mean()), 4), "prevalence": round(float(camus_y.mean()), 4)}}

    width = np.linspace(0.0, 0.5, 501)
    chosen = 0.0
    for w in width:
        d = (camus_p < 0.5 - w) | (camus_p > 0.5 + w)
        if d.sum() and (((camus_p > 0.5 + w) != camus_y) & d).sum() / d.sum() <= 0.10:
            chosen = w
            break
    d = (cons_p["<50"] < 0.5 - chosen) | (cons_p["<50"] > 0.5 + chosen)
    d_c = (camus_p < 0.5 - chosen) | (camus_p > 0.5 + chosen)
    err_e = lambda i: float((((cons_p["<50"][i] > 0.5 + chosen) != y50[i]) & d[i]).sum() / max(d[i].sum(), 1))
    result["calibrated_band"] = {"half_width": round(float(chosen), 3), "camus_error": round(float((((camus_p > 0.5 + chosen) != camus_y) & d_c).sum() / d_c.sum()), 4),
                                 "camus_coverage": round(float(d_c.mean()), 4), "external_error": round(err_e(np.arange(n)), 4),
                                 "external_error_ci": ci(boot(err_e, n)), "external_coverage": round(float(d.mean()), 4)}

    diff = ef.mean(1) - ef_ref
    stat = lambda i: (float(np.mean(np.abs(ef.mean(1)[i] - ef_ref[i]))), float(np.mean(ef.mean(1)[i] - ef_ref[i])), float(np.corrcoef(ef.mean(1)[i], ef_ref[i])[0, 1]))
    draws = boot(stat, n)
    result["ef_agreement_consensus"] = {"mae": [round(stat(np.arange(n))[0], 3), ci([d[0] for d in draws])], "bias": [round(stat(np.arange(n))[1], 3), ci([d[1] for d in draws])],
                                        "r": [round(stat(np.arange(n))[2], 3), ci([d[2] for d in draws])],
                                        "loa": [round(float(diff.mean() - 1.96 * diff.std(ddof=1)), 2), round(float(diff.mean() + 1.96 * diff.std(ddof=1)), 2)],
                                        "camus_mae": camus["ef"]["mae"]["value"], "camus_bias": camus["ef"]["bias"]["value"], "camus_r": camus["ef"]["r"]["value"]}

    scores = {"three-zone + uncertainty": signals["probability_uncertainty"], "between-ensemble EF SD": signals["between_ensemble_ef_sd"],
              "low confidence": signals["low_segmentation_confidence"], "random": RNG.random(n)}
    curves, aurc = {}, {}
    for key, s in scores.items():
        order = np.argsort(s, kind="stable")
        cum = np.cumsum(miss[order]) / np.arange(1, n + 1)
        curves[key] = cum
        aurc[key] = round(float(cum.mean()), 4)
    result["risk_coverage"] = {"aurc": aurc, "error_at_full_coverage": round(float(miss.mean()), 4)}

    tertile = np.digitize(vec[:, :, 5].mean(1), np.quantile(vec[:, :, 5].mean(1), [1 / 3, 2 / 3]))
    result["exploratory_confidence_tertiles"] = [{"tertile": int(t), "n": int((tertile == t).sum()), "error_all": round(float(miss[tertile == t].mean()), 4),
                                                  "coverage": round(float(cons_dec["<50"][tertile == t].mean()), 4),
                                                  "error_decided": round(float(((cons_zone["<50"] != y50) & cons_dec["<50"])[tertile == t].sum() / max(cons_dec["<50"][tertile == t].sum(), 1)), 4)} for t in range(3)]
    (OUT / "phase1a_results.json").write_text(json.dumps(result, indent=1))

    plt.rcParams.update({"font.size": 8, "axes.spines.top": False, "axes.spines.right": False})
    fig, ax = plt.subplots(2, 3, figsize=(11, 6.4))
    for key, cum in curves.items():
        ax[0, 0].plot(np.arange(1, n + 1) / n, cum, label=key, lw=1.4)
    ax[0, 0].plot(cons_dec["<50"].mean(), ((cons_zone["<50"] != y50) & cons_dec["<50"]).sum() / max(cons_dec["<50"].sum(), 1), "ko", label="fixed 0.25 to 0.75 band")
    ax[0, 0].set(xlabel="Coverage", ylabel="Misclassification rate", title="Risk-coverage, EF <50%")
    ax[0, 0].legend(frameon=False, fontsize=6.5)
    ax[0, 1].plot([0, 1], [0, 1], color="grey", lw=0.8)
    ax[0, 1].plot([(p[which == b]).mean() for b in range(10) if (which == b).any()], [y50[which == b].mean() for b in range(10) if (which == b).any()], "o-", label="EchoNet-Dynamic test")
    ax[0, 1].plot([(camus_p[cw == b]).mean() for b in range(10) if (cw == b).any()], [camus_y[cw == b].mean() for b in range(10) if (cw == b).any()], "s-", label="CAMUS cross-validation")
    ax[0, 1].set(xlabel="Predicted probability of EF <50%", ylabel="Observed proportion", title="Reliability"); ax[0, 1].legend(frameon=False, fontsize=6.5)
    mean_ef = ef.mean(1)
    ax[0, 2].scatter(ef_ref, mean_ef, s=4, alpha=0.4); ax[0, 2].plot([10, 85], [10, 85], color="grey", lw=0.8)
    ax[0, 2].set(xlabel="Reference EF (%)", ylabel="Estimated EF (%)", title="EF agreement")
    names = list(RULES)
    cov_c = [h1[k]["coverage_camus"] for k, _ in names]; cov_e = [h1[k]["coverage"] for k, _ in names]
    pos = np.arange(3)
    ax[1, 0].bar(pos - 0.18, cov_c, 0.36, label="CAMUS"); ax[1, 0].bar(pos + 0.18, cov_e, 0.36, label="EchoNet-Dynamic")
    ax[1, 0].set_xticks(pos, ["<50", "<45", "≤40"]); ax[1, 0].set(ylabel="Coverage (decided)", title="Coverage by cut-off"); ax[1, 0].legend(frameon=False, fontsize=6.5)
    ax[1, 1].bar(pos - 0.18, [h1[k]["error_all"] for k, _ in names], 0.36, label="all patients")
    ax[1, 1].bar(pos + 0.18, [h1[k]["error_decided"] for k, _ in names], 0.36, label="decided only")
    ax[1, 1].set_xticks(pos, ["<50", "<45", "≤40"]); ax[1, 1].set(ylabel="Misclassification rate", title="Replicate-pooled error"); ax[1, 1].legend(frameon=False, fontsize=6.5)
    labels_s = list(h3)
    ax[1, 2].errorbar([h3[k]["auroc"] for k in labels_s], range(len(labels_s)), xerr=[[h3[k]["auroc"] - h3[k]["ci"][0] for k in labels_s], [h3[k]["ci"][1] - h3[k]["auroc"] for k in labels_s]], fmt="o")
    ax[1, 2].axvline(0.5, color="grey", lw=0.8); ax[1, 2].set_yticks(range(len(labels_s)), [k.replace("_", " ") for k in labels_s], fontsize=6.5); ax[1, 2].set(xlabel="AUROC for misclassification (EF <50%)", title="Shift signals")
    fig.tight_layout()
    fig.savefig(OUT / "figure_external.png", dpi=300); fig.savefig(OUT / "figure_external.pdf")
    print(json.dumps({k: result[k] for k in ("n_total", "n_analysed", "status_counts", "H1_H2", "H3", "calibration_lt50", "calibrated_band", "ef_agreement_consensus", "risk_coverage")}, indent=1))


if __name__ == "__main__":
    main()

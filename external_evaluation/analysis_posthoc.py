import json, pathlib, sys
import numpy as np
from scipy.stats import rankdata
from scipy.optimize import minimize

RAW, OOF, SAVED, OUT = (pathlib.Path(v) for v in sys.argv[1:5])
saved = json.loads(SAVED.read_text(encoding='utf8'))
rows = [json.loads(l) for l in RAW.read_text(encoding='utf8').splitlines()]
ok = [r for r in rows if r['status'] == 'ok' and all(r['folds'].get(str(f)) for f in range(5))]
oof = json.loads(OOF.read_text(encoding='utf8'))
N = len(ok)
ref = np.array([r['ef_reference'] for r in ok])
ef = np.array([[r['folds'][str(f)]['ef'] for f in range(5)] for r in ok])
RULES = {'<50': (ref < 50, '<50%'), '<45': (ref < 45, '<45%'), '<=40': (ref <= 40, '\u226440%')}
PR = {k: np.array([[r['folds'][str(f)]['odds'][key]['probability'] for f in range(5)] for r in ok]) for k, (_, key) in RULES.items()}
TH = {k: {r['folds'][str(f)]['odds'][key]['threshold'] for r in ok for f in range(5)} for k, (_, key) in RULES.items()}
assert all(len(v) == 1 for v in TH.values())
TH = {k: v.pop() for k, v in TH.items()}
RNG = np.random.default_rng(20261203)
IDX = RNG.integers(0, N, (2000, N))


def ci(f, n=N, idx=IDX):
    d = np.array([f(i) for i in idx], float)
    return [float(np.nanpercentile(d, 2.5)), float(np.nanpercentile(d, 97.5))]


def div(a, b):
    return float(a / b) if b else float('nan')


def auroc(y, s):
    n1, n0 = y.sum(), (~y).sum()
    return float((rankdata(s)[y].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


out = {'n': N, 'total': len(rows), 'failed': [r['status'] for r in rows if r not in ok], 'thresholds': TH}
checks = []


def check(name, a, b, tol=6e-4):
    checks.append((name, round(float(a), 4), b, abs(a - b) <= tol))


miss = None
for k, (y, _) in RULES.items():
    p = PR[k]
    pos = p >= TH[k]
    dec = (p < .25) | (p > .75)
    zone = p > .75
    e_all = (pos != y[:, None])
    e_dec = (zone != y[:, None]) & dec
    h = saved['H1_H2'][k]
    check(k + ' error_all', e_all.mean(), h['error_all'])
    check(k + ' error_decided', e_dec.sum() / dec.sum(), h['error_decided'])
    check(k + ' difference', np.mean(e_all.mean(0) - e_dec.sum(0) / dec.sum(0)), h['difference'])
    check(k + ' coverage', dec.mean(), h['coverage'])
    cp = p.mean(1)
    cpred = cp >= TH[k]
    cdec = (cp < .25) | (cp > .75)
    czone = cp > .75
    for grp, m, call in (('all', np.ones(N, bool), cpred), ('decided', cdec, czone)):
        yy, cc = y[m], call[m]
        tp, fp, tn, fn = (yy & cc).sum(), (~yy & cc).sum(), (~yy & ~cc).sum(), (yy & ~cc).sum()
        vals = {'accuracy': (tp + tn) / m.sum(), 'sensitivity': tp / (tp + fn), 'specificity': tn / (tn + fp), 'ppv': tp / (tp + fp), 'npv': tn / (tn + fn), 'f1': 2 * tp / (2 * tp + fp + fn), 'auroc': auroc(yy, cp[m])}
        for mm, v in vals.items():
            check(f'{k} {grp} {mm}', v, saved['decision_metrics_consensus'][k][grp][mm]['value'])
        out.setdefault('confusion', {})[f'{k} {grp}'] = [int(tp), int(fp), int(tn), int(fn), int(m.sum())]
    half = cp >= .5
    err_half = (half != y).astype(float)
    same = lambda i, e=err_half, m=cdec: float(e[i].mean() - e[i][m[i]].mean())
    err_thr = (cpred != y).astype(float)
    sub = lambda i, e=err_thr, m=cdec: float(e[i].mean() - e[i][m[i]].mean())
    out.setdefault('same_rule', {})[k] = {
        'half_all': float(err_half.mean()), 'half_decided': float(err_half[cdec].mean()), 'half_deferred': float(err_half[~cdec].mean()),
        'half_diff': same(np.arange(N)), 'half_diff_ci': ci(same),
        'thr_all': float(err_thr.mean()), 'thr_decided': float(err_thr[cdec].mean()), 'thr_diff': sub(np.arange(N)), 'thr_diff_ci': ci(sub),
        'coverage': float(cdec.mean()), 'coverage_ci': ci(lambda i, m=cdec: float(m[i].mean())), 'coverage_total': float(cdec.sum() / len(rows))}
    call = czone | ~cdec
    tp, fp, tn, fn = (y & call).sum(), (~y & call).sum(), (~y & ~call).sum(), (y & ~call).sum()
    out.setdefault('refer', {})[k] = {
        'sens': div(tp, tp + fn), 'sens_ci': ci(lambda i, y=y, c=call: div((y[i] & c[i]).sum(), y[i].sum())),
        'spec': div(tn, tn + fp), 'spec_ci': ci(lambda i, y=y, c=call: div((~y[i] & ~c[i]).sum(), (~y[i]).sum())),
        'ppv': div(tp, tp + fp), 'npv': div(tn, tn + fn), 'referred': float(call.mean())}
    out.setdefault('flow', {})[k] = {
        'pos': int(y.sum()), 'pos_called_pos': int((y & czone).sum()), 'pos_deferred': int((y & ~cdec).sum()), 'pos_called_neg': int((y & cdec & ~czone).sum()),
        'neg_called_neg': int((~y & cdec & ~czone).sum()), 'neg_deferred': int((~y & ~cdec).sum()), 'neg_called_pos': int((~y & czone).sum())}
    nb = {}
    for t in (.1, .2, .3, .4, .5):
        c = cp >= t
        nb[str(t)] = {'model': float((y & c).sum() / N - (~y & c).sum() / N * t / (1 - t)), 'all': float(y.mean() - (1 - y.mean()) * t / (1 - t))}
    out.setdefault('net_benefit', {})[k] = nb
    if k == '<50':
        miss = cpred != y
        prob50, y50, dec50 = cp, y, cdec


def logistic(p, y):
    x = np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))
    y = y.astype(float)

    def nll(w, X):
        z = X @ w
        pr = 1 / (1 + np.exp(-z))
        return np.sum(np.logaddexp(0, z) - y * z), X.T @ (pr - y)
    X = np.c_[np.ones_like(x), x]
    slope = minimize(nll, [0, 1], args=(X,), jac=True, method='BFGS').x

    def nll0(a):
        z = a[0] + x
        return np.sum(np.logaddexp(0, z) - y * z), np.array([np.sum(1 / (1 + np.exp(-z)) - y)])
    inter = minimize(nll0, [0], jac=True, method='BFGS').x[0]
    return float(inter), float(slope[1])


def ece(p, y):
    b = np.clip(np.digitize(p, np.linspace(0, 1, 11)) - 1, 0, 9)
    return float(sum((b == j).sum() / len(p) * abs(p[b == j].mean() - y[b == j].mean()) for j in range(10) if (b == j).any()))


cam_p = np.array([v['odds']['<50%']['probability'] for v in oof.values()])
cam_y = np.array([v['ef_reference'] < 50 for v in oof.values()])
M = len(cam_p)
IDM = RNG.integers(0, M, (2000, M))
out['calibration'] = {}
for name, p, y, idx in (('external', prob50, y50, IDX), ('camus', cam_p, cam_y, IDM)):
    a, s = logistic(p, y)
    boots = np.array([logistic(p[i], y[i]) for i in idx[:1000]])
    out['calibration'][name] = {
        'intercept': a, 'intercept_ci': [float(v) for v in np.percentile(boots[:, 0], [2.5, 97.5])],
        'slope': s, 'slope_ci': [float(v) for v in np.percentile(boots[:, 1], [2.5, 97.5])],
        'ece': ece(p, y), 'ece_ci': ci(lambda i, p=p, y=y: ece(p[i], y[i]), idx=idx),
        'brier': float(np.mean((p - y) ** 2)), 'brier_ci': ci(lambda i, p=p, y=y: float(np.mean((p[i] - y[i]) ** 2)), idx=idx)}
check('ece', out['calibration']['external']['ece'], saved['calibration_lt50']['external']['ece'])
check('brier', out['calibration']['external']['brier'], saved['calibration_lt50']['external']['brier'])
check('ece camus', out['calibration']['camus']['ece'], saved['calibration_lt50']['camus']['ece'])
vec = np.array([[r['folds'][str(f)]['vector'] for f in range(5)] for r in ok])
inst = np.array([np.nan if r['instability'] is None else r['instability'] for r in ok])
out['instability_missing'] = int(np.isnan(inst).sum())
inst = np.where(np.isnan(inst), np.nanmedian(inst), inst)
sig = {'between_ensemble_ef_sd': ef.std(1), 'mean_within_ensemble_ef_spread': vec[:, :, 4].mean(1), 'low_segmentation_confidence': 1 - vec[:, :, 5].mean(1),
       'lv_area_curve_instability': inst, 'probability_uncertainty': 1 - 2 * np.abs(prob50 - .5)}
for k, s in sig.items():
    check(k, auroc(miss, s), saved['H3']['signals'][k]['auroc'])
check('n_miss', miss.sum(), saved['H3']['n_misclassified'], 0)
diff = ef.mean(1) - ref
check('mae', np.abs(diff).mean(), saved['ef_agreement_consensus']['mae'][0], 6e-3)
check('bias', diff.mean(), saved['ef_agreement_consensus']['bias'][0], 6e-3)
check('r', np.corrcoef(ef.mean(1), ref)[0, 1], saved['ef_agreement_consensus']['r'][0], 6e-3)
strata = [('\u226435', ref <= 35), ('35 to 45', (ref > 35) & (ref < 45)), ('45 to 55', (ref >= 45) & (ref < 55)), ('55 to 65', (ref >= 55) & (ref < 65)), ('\u226565', ref >= 65)]
out['strata'] = [{'band': s, 'n': int(m.sum()), 'coverage': float(dec50[m].mean()), 'error_decided': div((((prob50 > .75) != y50) & dec50 & m).sum(), (dec50 & m).sum()), 'error_all': float(miss[m].mean()),
                  'mae': float(np.abs(diff[m]).mean()), 'bias': float(diff[m].mean())} for s, m in strata]
frames = np.array([r['frames'] for r in ok])
out['frames'] = {'median': float(np.median(frames)), 'q1': float(np.percentile(frames, 25)), 'q3': float(np.percentile(frames, 75))}
out['reference_ef'] = {'mean': float(ref.mean()), 'sd': float(ref.std(ddof=1)), 'median': float(np.median(ref)), 'q1': float(np.percentile(ref, 25)), 'q3': float(np.percentile(ref, 75))}
cref = np.array([v['ef_reference'] for v in oof.values()])
out['camus_ef'] = {'mean': float(cref.mean()), 'sd': float(cref.std(ddof=1))}
out['checks_total'] = len(checks)
out['checks_failed'] = [c for c in checks if not c[3]]
OUT.write_text(json.dumps(out, indent=1), encoding='utf8')
print(json.dumps(out, indent=1))

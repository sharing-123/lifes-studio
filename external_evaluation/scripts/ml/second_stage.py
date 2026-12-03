"""Nested second stage of amendment 2: EF regressor and cut-off classifiers, fitted on training folds only."""
import numpy as np
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.model_selection import StratifiedKFold

from server import stacker

CUTS = {"≤40%": lambda ef: ef <= 40, "<45%": lambda ef: ef < 45, "<50%": lambda ef: ef < 50}
CANDIDATES = [("ridge", 0.3), ("ridge", 3.0), ("ridge", 30.0), ("trees", 3), ("trees", 8)]


def _inner(y):
    bands = np.digitize(y, [40.5, 49.5])
    return StratifiedKFold(5, shuffle=True, random_state=2026).split(y, bands)


def _scaling(x):
    scale = x.std(0)
    scale[scale == 0] = 1
    return x.mean(0), scale


def fit_regressor(x, y, choice) -> dict:
    kind, value = choice
    if kind == "ridge":
        mean, scale = _scaling(x)
        model = Ridge(alpha=value).fit((x - mean) / scale, y)
        return {"kind": "ridge", "mean": mean.tolist(), "scale": scale.tolist(), "coef": model.coef_.tolist(), "intercept": float(model.intercept_)}
    forest = ExtraTreesRegressor(n_estimators=150, min_samples_leaf=value, max_features=0.7, random_state=2026).fit(x, y)
    trees = [{"left": t.tree_.children_left.tolist(), "right": t.tree_.children_right.tolist(), "feature": t.tree_.feature.tolist(),
              "threshold": t.tree_.threshold.tolist(), "value": t.tree_.value[:, 0, 0].tolist()} for t in forest.estimators_]
    return {"kind": "trees", "trees": trees}


def fit_classifier(x, labels) -> dict:
    mean, scale = _scaling(x)
    model = LogisticRegression(C=1.0, max_iter=5000).fit((x - mean) / scale, labels)
    return {"mean": mean.tolist(), "scale": scale.tolist(), "coef": model.coef_[0].tolist(), "intercept": float(model.intercept_[0]), "threshold": 0.5}


def balanced_threshold(probability, labels) -> float:
    """Threshold maximising min(sensitivity, specificity)."""
    values = np.unique(probability)
    candidates = (values[1:] + values[:-1]) / 2 if len(values) > 1 else np.array([0.5])
    scores = [min((probability[labels] >= c).mean(), (probability[~labels] < c).mean()) for c in candidates]
    best = np.flatnonzero(np.array(scores) == max(scores))
    return float(candidates[best[len(best) // 2]])


def fit(x, y) -> dict:
    """Whole second stage on one training set, every choice made by inner cross-validation inside it."""
    errors = []
    splits = list(_inner(y))
    for choice in CANDIDATES:
        error = 0.0
        for train, held in splits:
            model = fit_regressor(x[train], y[train], choice)
            error += sum(abs(stacker.regress(model, row) - target) for row, target in zip(x[held], y[held]))
        errors.append(error / len(y))
    choice = CANDIDATES[int(np.argmin(errors))]
    classifiers = {}
    for name, rule in CUTS.items():
        labels = rule(y)
        out = np.zeros(len(y))
        for train, held in splits:
            model = fit_classifier(x[train], labels[train])
            out[held] = [stacker.classify({name: model}, row)[name]["probability"] for row in x[held]]
        final = fit_classifier(x, labels)
        final["threshold"] = balanced_threshold(out, labels)
        classifiers[name] = final
    return {"regressor": fit_regressor(x, y, choice), "classifiers": classifiers, "choice": list(choice), "inner_mae": float(min(errors))}

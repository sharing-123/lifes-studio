"""Second-stage EF regression and cut-off probabilities, evaluated with numpy from plain JSON."""
import numpy as np


def _linear(model: dict, x: np.ndarray) -> float:
    scaled = (x - np.array(model["mean"])) / np.array(model["scale"])
    return float(scaled @ np.array(model["coef"]) + model["intercept"])


def regress(model: dict, x: np.ndarray) -> float:
    if model["kind"] == "ridge":
        return _linear(model, x)
    values = []
    single = x.astype(np.float32)  # scikit-learn splits on float32
    for tree in model["trees"]:
        node = 0
        while tree["left"][node] >= 0:
            node = tree["left"][node] if single[tree["feature"][node]] <= tree["threshold"][node] else tree["right"][node]
        values.append(tree["value"][node])
    return float(np.mean(values))


def classify(classifiers: dict, x: np.ndarray, band=(0.25, 0.75)) -> dict:
    out = {}
    for cutoff, model in classifiers.items():
        probability = float(1 / (1 + np.exp(-_linear(model, x))))
        zone = "positive" if probability > band[1] else "negative" if probability < band[0] else "indeterminate"
        out[cutoff] = {"probability": round(probability, 4), "threshold": round(model["threshold"], 4),
                       "positive": probability >= model["threshold"], "zone": zone}
    return out

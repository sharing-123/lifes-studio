"""Deterministic exports retaining the research-use restriction."""
import csv
import io
import json



def safe_cell(value):
    value = str(value)
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def case_csv(case):
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["field", "value"])
    for key in ("id", "title", "view", "platform", "reviewed", "created_at", "updated_at", "notes"):
        writer.writerow([key, safe_cell(case.get(key, ""))])
    for key in ("source", "warnings"):
        if key in case["analysis"]:
            writer.writerow([key, safe_cell(json.dumps(case["analysis"][key], ensure_ascii=False))])
    for section in ("media", "quality", "inference", "measurements"):
        for key, value in case["analysis"].get(section, {}).items():
            writer.writerow([section + "." + key, safe_cell(json.dumps(value, ensure_ascii=False))])
    writer.writerow(["annotations", safe_cell(json.dumps(case["annotations"], ensure_ascii=False))])
    writer.writerow(["clinical_use", "Research only; no validated autonomous diagnosis"])
    writer.writerow(["record_provenance", "Client-supplied model summaries; annotation geometry recomputed by server; calibration and anatomical accuracy require reviewer verification"])
    return output.getvalue().encode("utf-8-sig")



from .report import case_pdf

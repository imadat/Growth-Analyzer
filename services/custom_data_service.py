"""User-entered measurements share the rate plotting and statistics payload."""

import copy
import math
import re


class CustomDataService:
    @staticmethod
    def normalize(raw=None):
        raw = {"items": [], "rows": []} if raw is None else raw
        if not isinstance(raw, dict) or not isinstance(raw.get("items"), list) or not isinstance(raw.get("rows"), list):
            raise ValueError("Custom data must contain items and rows.")
        items = [str(item).strip() for item in raw["items"]]
        if any(not item for item in items) or len(set(items)) != len(items):
            raise ValueError("Custom item names must be nonempty and unique.")
        rows = []
        samples = set()
        for row in raw["rows"]:
            sample = str(row.get("sample", "")).strip()
            if not sample or sample in samples:
                raise ValueError("Custom sample names must be nonempty and unique.")
            samples.add(sample)
            values = {}
            for item in items:
                value = row.get("values", {}).get(item)
                if value is None or isinstance(value, str) and not value.strip():
                    values[item] = None
                    continue
                if isinstance(value, bool) or not isinstance(value, (str, float, int)) or not re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?", str(value).strip(), re.I):
                    raise ValueError(f"Enter a finite number or leave the cell blank: {value}")
                number = float(value)
                if not math.isfinite(number):
                    raise ValueError(f"Enter a finite number or leave the cell blank: {value}")
                values[item] = number
            rows.append({"sample": sample, "values": values})
        return {"items": items, "rows": rows}

    @classmethod
    def merge(cls, rate, raw=None):
        custom = cls.normalize(raw)
        result = copy.deepcopy(rate)
        result["calculatedSamples"] = list(rate["samples"])
        result["customItems"] = {f"Custom: {item}": item for item in custom["items"]}
        if set(result["customItems"]) & set(rate["items"]):
            raise ValueError("A custom item conflicts with a calculated item.")
        result["items"].extend(result["customItems"])
        for row in custom["rows"] if custom["items"] else []:
            sample = row["sample"]
            if sample not in result["samples"]:
                result["samples"].append(sample)
            values = result["values"].setdefault(sample, {})
            details = result["details"].setdefault(sample, {})
            for item, value in row["values"].items():
                key = f"Custom: {item}"
                values[key] = value
                details[key] = {"value": value, "status": "custom"}
        return result

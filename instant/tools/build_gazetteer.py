"""Builds data/gazetteer.json from the USGS Domestic Names file for Wisconsin (public domain).
Usage: python build_gazetteer.py DomesticNames_WI.txt"""
import csv, json, re, sys
from pathlib import Path
KEEP = {"Populated Place": "P", "Civil": "C", "Lake": "L", "Reservoir": "R", "Stream": "S", "Bay": "B", "Valley": "V",
        "Ridge": "G", "Summit": "M", "Island": "I", "Cape": "E", "Falls": "F"}
SKIP_CIVIL = ("State of", "County", "Reservation", "Indian")
rows, dropped = [], 0
with open(sys.argv[1], encoding="utf-8-sig") as f:
    for r in csv.DictReader(f, delimiter="|"):
        code, name = KEEP.get(r["feature_class"]), r["feature_name"]
        lat, lon = float(r["prim_lat_dec"] or 0), float(r["prim_long_dec"] or 0)
        if not code or "(historical)" in name or not lat or r["state_name"] != "Wisconsin" or (code == "C" and any(s in name for s in SKIP_CIVIL)):
            dropped += 1; continue
        name = re.sub(r"\s+\d+[A-Z]?(-\d+)?$", "", name)  # dam inventory numbers, as in Lower Taliesin Lake 12
        rows.append([name, code, round(lon, 5), round(lat, 5), r["county_name"]])
rows.sort()
out = Path(__file__).resolve().parent.parent / "data" / "gazetteer.json"
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(rows), "names kept,", dropped, "dropped,", out.stat().st_size // 1024, "KB")

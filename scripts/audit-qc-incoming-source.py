"""Read-only coverage of incoming QC Excel sheets against extracted references."""
import hashlib
import io
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

archive, sources_path, destination = map(Path, sys.argv[1:4])
sources = [r for r in json.loads(sources_path.read_text(encoding="utf-8")) if r["source"]["archive"] == "اقلام ورودی.zip"]
actual = []
with zipfile.ZipFile(archive) as package:
    for name in package.namelist():
        if not name.endswith(".xlsx"):
            continue
        raw = package.read(name)
        digest = hashlib.sha256(raw).hexdigest()
        with zipfile.ZipFile(io.BytesIO(raw)) as workbook:
            sheets = ET.fromstring(workbook.read("xl/workbook.xml")).findall("{*}sheets/{*}sheet")
            for sheet in sheets:
                actual.append({"file": name, "sheet": sheet.attrib["name"], "sha256": digest})
missing = [r for r in actual if not any(s["source"]["file"] == r["file"] and s["source"]["sheet"] == r["sheet"] and s["source"]["sha256"] == r["sha256"] for s in sources)]
extra = [r["key"] for r in sources if not any(s["file"] == r["source"]["file"] and s["sheet"] == r["source"]["sheet"] for s in actual)]
result = {"archiveSha256": hashlib.sha256(archive.read_bytes()).hexdigest(), "sourceSheets": len(actual), "extractedRows": len(sources), "missingOrChanged": missing, "extra": extra,
          "stages": {stage: sum(s["stage"] == stage for s in sources) for stage in ["incoming", "injection", "imported"]}}
destination.parent.mkdir(parents=True, exist_ok=True)
destination.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
print(json.dumps({k: v for k, v in result.items() if k != "archiveSha256"}, ensure_ascii=False))
if missing or extra:
    raise SystemExit(1)

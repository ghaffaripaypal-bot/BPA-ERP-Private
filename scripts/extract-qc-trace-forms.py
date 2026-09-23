"""Extract FR-QC-04 labels only; never copy filled operational examples."""
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

import openpyxl

archive = Path(sys.argv[1])
destination = Path(sys.argv[2])
with zipfile.ZipFile(archive) as package:
    workbooks = [name for name in package.namelist() if name.endswith(".xlsx")]
    if len(workbooks) != 1:
        raise ValueError("Expected exactly one blank FR-QC-04 workbook")
    raw = package.read(workbooks[0])
    workbook = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    templates = []
    for sheet in workbook:
        rows = list(sheet.iter_rows(min_row=1, max_row=10))
        headers = rows[5]
        categories = rows[4]
        details = rows[6]
        dates = rows[9]
        group = ""
        fields = []
        for index, cell in enumerate(headers):
            if categories[index].value is not None:
                group = str(categories[index].value).strip()
            if cell.value is None:
                continue
            fields.append({
                "column": cell.column_letter,
                "group": group,
                "label": str(cell.value).strip(),
                "detailLabel": str(details[index].value).strip() if details[index].value is not None else "",
                "dateLabel": str(dates[index].value).strip() if dates[index].value is not None else "",
            })
        templates.append({
            "sheet": sheet.title,
            "formCode": "FR-QC-04",
            "source": workbooks[0],
            "sha256": hashlib.sha256(raw).hexdigest(),
            "fields": fields,
        })
with destination.open("w", encoding="utf-8", newline="\n") as output:
    output.write(json.dumps(templates, ensure_ascii=False, indent=2) + "\n")
print(json.dumps({"sheets": len(templates), "fields": sum(len(row["fields"]) for row in templates)}, ensure_ascii=False))

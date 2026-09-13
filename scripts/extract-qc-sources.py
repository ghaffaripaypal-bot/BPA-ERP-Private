"""Read-only Excel extraction. Never imports filled records or approves templates."""
import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path
import openpyxl

parser = argparse.ArgumentParser()
parser.add_argument('folder', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
archives = ['اقلام ورودی.zip', 'حین تولید استپلر.zip', 'حین تولید کلیپس.zip', 'محصول نهایی.zip', 'تروکار.zip']
templates = []
def clean(value):
    return re.sub(r'\s+', ' ', str(value or '')).strip()

for archive_name in archives:
    with zipfile.ZipFile(args.folder / archive_name) as archive:
        for entry in archive.infolist():
            if not entry.filename.endswith('.xlsx'):
                continue
            raw = archive.read(entry)
            workbook = openpyxl.load_workbook(io.BytesIO(raw), data_only=False)
            for sheet in workbook:
                incoming = archive_name == 'اقلام ورودی.zip'
                final = archive_name == 'محصول نهایی.zip'
                # The older trocar workbook also contains packaging sheets. The
                # explicit final-product archive is the final-QC source instead.
                if not incoming and not final and 'بسته' in sheet.title:
                    continue
                stage = ('injection' if 'اقلام تزریقی/' in entry.filename else 'imported' if 'اقلام وارداتی/' in entry.filename else 'incoming') if incoming else 'final' if final else 'in_process'
                def val(address):
                    value = sheet[address].value
                    if value is None:
                        for merged in sheet.merged_cells.ranges:
                            if address in merged:
                                value = sheet.cell(merged.min_row, merged.min_col).value
                                break
                    return clean(value)
                header = val('A2' if incoming else 'A4')
                code = clean(header.split('کد قطعه')[-1].lstrip(' :')) if incoming else clean(val('E4' if final else 'H4').split(':')[-1])
                label = clean(header.split('کد قطعه')[0].split(':', 1)[-1]) if incoming else Path(entry.filename).stem
                parameters = []
                scrap = []
                for r in range(1, sheet.max_row + 1):
                    for cell in sheet[r]:
                        text = clean(cell.value)
                        if text.startswith('ضایعات'):
                            scrap.append({'label':text.split(':')[0].strip(), 'cell':cell.coordinate})
                    if not isinstance(sheet[f'A{r}'].value, (int, float)):
                        continue
                    specification = val(f'C{r}' if incoming else f'F{r}')
                    criterion = val(f'B{r}' if incoming else f'C{r}' if final else f'D{r}')
                    if not specification or not criterion:
                        continue
                    tolerance = re.fullmatch(r'(\d+(?:\.\d+)?)\s*±\s*(\d+(?:\.\d+)?)\s*(.*)', specification)
                    minimum = maximum = None
                    unit = ''
                    if tolerance:
                        center, delta = float(tolerance[1]), float(tolerance[2])
                        minimum, maximum, unit = center-delta, center+delta, tolerance[3]
                    parameters.append({'category': val(f'B{r}') if not incoming else '', 'criterion':criterion,
                        'specification':specification, 'resultType':'number' if tolerance else 'pass_fail',
                        'minValue':minimum, 'maxValue':maximum, 'unit':unit,
                        'methodTool':val(f'R{r}') if incoming else val(f'H{r}') if not final and val('H5')=='ابزار کنترلی' else '',
                        'sourceCell': f'C{r}' if incoming else f'F{r}'})
                if not parameters:
                    raise ValueError(f'No criteria parsed: {entry.filename} / {sheet.title}')
                key = hashlib.sha256(f'{archive_name}/{entry.filename}/{sheet.title}'.encode()).hexdigest()[:20]
                templates.append({'key':key, 'stage':stage, 'label':label, 'entityCode':code,
                    'moduleLabel':header.split(':',1)[-1].strip() if stage=='in_process' else '',
                    'source':{'archive':archive_name, 'file':entry.filename, 'sheet':sheet.title,
                        'sha256':hashlib.sha256(raw).hexdigest(), 'form':'FR-QC-01' if incoming else 'FR-QC-03' if final else 'FR-QC-02', 'revision':'02'},
                    'sampleMode':'visits', 'parameters':parameters, 'scrapFields':scrap})
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(templates, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(f'Extracted {len(templates)} source templates, {sum(len(t["parameters"]) for t in templates)} parameters; no operational records imported.')

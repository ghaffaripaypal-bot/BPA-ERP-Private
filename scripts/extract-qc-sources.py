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
                header = val('A4')
                issues = []
                if incoming:
                    # Incoming workbooks use A2 or A3 and either code label.
                    # Read the labelled cell, never infer a part code from filename.
                    headers = [(cell.coordinate, clean(cell.value)) for row in sheet.iter_rows(min_row=1,max_row=5)
                        for cell in row if cell.value is not None and re.search(r'کد\s+(?:قطعه|محصول)\s*:', clean(cell.value))]
                    headers = [(address,text) for address,text in headers if 'شرح' in text]
                    if len(headers) == 1:
                        header_cell,header = headers[0]
                        match = re.search(r'کد\s+(?:قطعه|محصول)\s*:\s*([A-Za-z][A-Za-z0-9/-]*)', header)
                        code = match[1].upper() if match else ''
                        label = clean(re.split(r'کد\s+(?:قطعه|محصول)',header)[0].split(':',1)[-1])
                    else:
                        header_cell='';code='';label=Path(entry.filename).stem
                        issues.append('عنوان و کد قطعه از سربرگ یکتا قابل استخراج نیست')
                    if 'حین تولید' in sheet.title:
                        issues.append('شیت حین تولید در بسته اقلام ورودی؛ مرحله و چیدمان باید بازبینی شود')
                    if not code: issues.append('کد قطعه در سربرگ مشخص نیست')
                else:
                    header_cell='E4' if final else 'H4'
                    code=clean(val(header_cell).split(':')[-1])
                    label=Path(entry.filename).stem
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
                    'importIssues':issues,'identitySourceCell':header_cell,
                    'source':{'archive':archive_name, 'file':entry.filename, 'sheet':sheet.title,
                        'sha256':hashlib.sha256(raw).hexdigest(), 'form':'FR-QC-01' if incoming else 'FR-QC-03' if final else 'FR-QC-02', 'revision':'02'},
                    'sampleMode':'visits', 'parameters':parameters, 'scrapFields':scrap})
# The owner reviewed these original sheets in card 7. Apply the same
# decisions when re-extracting the tracked reference from the workbooks.
by_key = {template['key']: template for template in templates}
shaft = by_key['2d64dbd09e2ffa354646']
second_shaft = by_key['7ea4f60a95d367208190']
if (shaft['source']['sha256'], second_shaft['source']['sha256']) != (
        'cffda9d2ff96f6b7b2725d29fe49e6d93596d6876b8f324b03ce04c21d49e96d',
        'e89ddc86ed6180feda3bc9bbbfdb2a1b54ed703ed0978b5fc470798464325f89'):
    raise ValueError('The reviewed ET004 sources changed. Review the merged checklist before regenerating it.')
shaft['parameters'].insert(1, second_shaft['parameters'][0])
shaft['mergedSources'] = [second_shaft['source']]
templates.remove(second_shaft)
templates.remove(by_key['f78d1827eace500b5fd5'])
by_key['c5b882d846ca046428a2']['entityCode'] = 'ET011'
cartridge = by_key['aed4d034dc9e0958af46']
cartridge['entityCode'] = 'ES010'
cartridge['label'] = 'کارتریج استپلر 60P'
for template in templates:
    if template['stage'] == 'incoming' and template['entityCode'] in {'EC010', 'ES029', 'EHL002', 'EC015', 'ET049'}:
        template['stage'] = 'imported'

# Conflicting source codes must not become two competing official templates.
for template in templates:
    if template['stage'] not in ['incoming','imported','injection'] or not template['entityCode']:
        continue
    peers=[t for t in templates if t['stage']==template['stage'] and t['entityCode']==template['entityCode']]
    if len(peers)>1:
        template['importIssues'].append('کد مشترک در چند فایل مرجع؛ تطبیق عنوان و کد باید رفع شود')
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_bytes((json.dumps(templates, ensure_ascii=False, indent=2)+'\n').encode('utf8'))
print(f'Extracted {len(templates)} source templates, {sum(len(t["parameters"]) for t in templates)} parameters; no operational records imported.')

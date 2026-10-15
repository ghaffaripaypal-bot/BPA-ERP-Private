"""Allowlisted trial upload: never include credentials, local storage or repo files."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parents[2]
output = root / 'output' / 'liara-trial'
context = output / 'context'
names = ['Dockerfile', '.dockerignore', 'package.json', 'package-lock.json',
         'server.mjs', 'manifest.json', 'bootstrap.json']
files = [context / name for name in names]
for directory in ['public', 'server']:
    files.extend(p for p in (context / directory).rglob('*') if p.is_file())
for file in files:
    if not file.is_file() or file.is_symlink():
        raise RuntimeError('Missing or unsafe artifact: ' + file.name)
    relative = file.relative_to(context).as_posix()
    if any(part in ['trial-data', 'credentials.json', 'node_modules', '.env', '.dev.vars']
           for part in file.relative_to(context).parts):
        raise RuntimeError('Private state is forbidden: ' + relative)
target = output / 'bpa-liara-trial.zip'
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for file in sorted(files):
        archive.write(file, file.relative_to(context).as_posix())
with zipfile.ZipFile(target) as archive:
    if archive.testzip() is not None:
        raise RuntimeError('Invalid archive')
    if any('credentials' in name or name.startswith('trial-data/') for name in archive.namelist()):
        raise RuntimeError('Forbidden archive content')
receipt = {'file': str(target), 'bytes': target.stat().st_size, 'files': len(files),
           'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'productionData': False}
(output / 'upload-manifest.json').write_text(json.dumps(receipt, indent=2), encoding='utf-8')
print(json.dumps(receipt))

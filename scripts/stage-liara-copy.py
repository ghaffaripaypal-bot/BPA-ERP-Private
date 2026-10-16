"""Extract a reviewed copy or first-cutover package into a fresh private context."""
import sys,pathlib,zipfile
root=pathlib.Path(__file__).resolve().parents[1]
output=(root/'output/liara-migration').resolve()
archive=pathlib.Path(sys.argv[1]).resolve();stage=pathlib.Path(sys.argv[2]).resolve()
if archive.parent!=output or stage.parent!=output or not stage.name.startswith('deploy-'):raise SystemExit('Private migration paths required')
allowed={'start.mjs','server.mjs','http.mjs','environment.mjs','sqlite.mjs','files.mjs','routes.mjs','package.json','package-lock.json','private-config.json','Dockerfile','.dockerignore','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','drive-backups.mjs','jobs.mjs','application-jobs.mjs'}
with zipfile.ZipFile(archive) as source:
    if sum(item.file_size for item in source.infolist())>256*1024*1024:raise SystemExit('Unexpected package size')
    for item in source.infolist():
        relative=pathlib.PurePosixPath(item.filename)
        if relative.is_absolute() or '..' in relative.parts or '\\' in item.filename:raise SystemExit('Unsafe archive path')
        if relative.parts[0] not in {'public','seed'} and item.filename not in allowed:raise SystemExit('Unexpected archive entry')
        if 'node_modules' in relative.parts:raise SystemExit('Unexpected bundled dependencies')
    stage.mkdir(mode=0o700)
    source.extractall(stage)
(stage/'.liaraignore').write_text('node_modules\ndata\n.git\n*.zip\n',encoding='utf8')
print('Reviewed private ERP archive staged without checkout or local credentials.')

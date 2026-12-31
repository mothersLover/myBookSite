"""Only in /opt/kuzbook-check on an isolated throwaway Compose project."""
from deploy import Site, run, output
from pathlib import Path
import os

if Path.cwd() != Path('/opt/kuzbook-check'):
    raise RuntimeError('Run in isolated project only')
site = Site('kuzbookcheck', 18086)
site.verify()
old = site.running_image()
file = site.files / '00000000-0000-4000-8000-000000000001-original'
file.write_bytes(b'original')
os.chown(file, 10001, 10001)
sql = site.db + ['psql','-U','books','-Atc']
run(*sql,"insert into books(title,description,planned) select 'Original','','1' where not exists (select from books)")
start = site.start

def simulate(image):
    if image == old:
        return start(image)
    run(*sql, "alter table books add column deploy_test int; update books set title='Changed'; create table deploy_only(id int)")
    file.write_bytes(b'changed')
    (site.files / '00000000-0000-4000-8000-000000000002').write_bytes(b'extra')
    start(image)
    site.check('http://127.0.0.1:18086', 1)

site.start = simulate
try:
    site.update('kuzbookcheck-broken:latest', 'bad')
except RuntimeError as err:
    if 'Health check failed' not in str(err):
        raise
else:
    raise RuntimeError('Test release unexpectedly passed')
assert old == site.running_image()
assert output(*sql, 'select title from books')=='Original'
assert output(*sql,"select to_regclass('deploy_only') is null")=='t'
assert output(*sql,"select count(*) from information_schema.columns where column_name='deploy_test'")=='0'
assert file.read_bytes()==b'original' and len(list(site.files.iterdir()))==1
assert not site.gate.exists()
assert list(site.backups.glob('safety-*.zip'))
site.verify()
print('PASS: rollback image, database schema, data, files and health')

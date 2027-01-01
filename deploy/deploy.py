#!/usr/bin/python3
"""Root-owned server tool. Install separately, never run scripts from the incoming commit."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
import zipfile


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def rotate_deployments(folder, newest):
    # Never infer the purpose of legacy safety archives from their age.
    copies = sorted((p for p in folder.iterdir()
                     if re.fullmatch(r'deploy-[0-9]{13}-[0-9a-f]{64}\.zip', p.name)
                     and not p.is_symlink() and p.is_file()), reverse=True)
    if not copies or copies[0] != newest:
        return
    for path in copies[3:]:
        path.unlink()
        (folder / ('.' + path.name + '.uploaded')).unlink(missing_ok=True)


class Site:
    def __init__(self, project, port):
        self.compose = ['docker', 'compose', '-p', project]
        self.image = project + '-app'
        self.port = port
        self.db = self.compose + ['exec', '-T', 'db']
        self.files = self.volume(project + '_downloads')
        self.backups = self.volume(project + '_backups')
        self.gate = self.volume(project + '_caddy_data') / 'deploying'
        self.state = Path('/var/lib') / (project + '-deploy')
        self.state.mkdir(mode=0o700, exist_ok=True)

    @staticmethod
    def volume(name):
        path = Path(output('docker', 'volume', 'inspect', '-f', '{{.Mountpoint}}', name))
        if not path.is_dir() or path.name != '_data' or path.parent.name != name:
            raise RuntimeError('Unexpected Docker volume: ' + name)
        return path

    def snapshot(self, work):
        dump = work / 'database.dump'
        rank = output(*self.db, 'psql', '-U', 'books', '-Atc',
                      'select max(installed_rank) from flyway_schema_history')
        if not rank.isdecimal():
            raise RuntimeError('No schema version')
        with dump.open('wb') as stream:
            run(*self.db, 'pg_dump', '-U', 'books', '-Fc', '--no-owner', '--no-acl', 'books', stdout=stream)
        with dump.open('rb') as stream:
            run(*self.db, 'pg_restore', '--list', stdin=stream, stdout=subprocess.DEVNULL)
        temp = work / 'snapshot.zip'
        with zipfile.ZipFile(temp, 'w') as archive:
            archive.write(dump, 'postgres-' + rank + '.dump')
            for path in self.files.iterdir():
                if path.is_symlink() or not path.is_file():
                    raise RuntimeError('Unexpected file in downloads volume')
                if not re.fullmatch(r'[0-9a-f-]{36}(-original|-thumb|-display|-stream|-card|-archived)?', path.name):
                    raise RuntimeError('Unknown asset format')
                archive.write(path, 'files/' + path.name)
        with zipfile.ZipFile(temp) as archive:
            if archive.testzip() is not None:
                raise RuntimeError('Invalid backup')
        with temp.open('rb') as stream:
            digest = hashlib.file_digest(stream, 'sha256').hexdigest()
        target = self.backups / f'deploy-{int(time.time()*1000)}-{digest}.zip'
        os.chown(temp, 10001, 10001)
        temp.replace(target)
        print('Verified pre-deploy backup:', target.name, flush=True)
        return target, dump

    def restore(self, archive, dump):
        # Recreate public inside the same transaction so new migration objects disappear too.
        with tempfile.TemporaryFile(dir=dump.parent) as sql, dump.open('rb') as source:
            sql.write(b'DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n')
            sql.flush()
            run(*self.db, 'pg_restore', '--no-owner', '--no-acl', '-f', '-', stdin=source, stdout=sql)
            sql.seek(0)
            run(*self.db, 'psql', '-U', 'books', '-X', '-q', '-1', '-f', '-', '-v', 'ON_ERROR_STOP=1',
                stdin=sql, stdout=subprocess.DEVNULL)
        with zipfile.ZipFile(archive) as z:
            names = set()
            for item in z.infolist():
                if not item.filename.startswith('files/'):
                    continue
                name = item.filename[6:]
                if Path(name).name != name or name in ('', '.', '..'):
                    raise RuntimeError('Invalid backup path')
                names.add(name)
                with z.open(item) as src, tempfile.NamedTemporaryFile(dir=self.files, delete=False) as dst:
                    shutil.copyfileobj(src, dst)
                os.chown(dst.name, 10001, 10001)
                os.replace(dst.name, self.files / name)
            for path in self.files.iterdir():
                if path.name not in names and path.is_file():
                    path.unlink()

    def start(self, image):
        run('docker', 'tag', image, self.image + ':latest')
        run(*self.compose, 'up', '-d', '--no-build', '--no-deps', '--force-recreate', 'app')
        if self.running_image() != output('docker', 'image', 'inspect', '-f', '{{.Id}}', image):
            raise RuntimeError('Wrong image started')

    def running_image(self):
        return output('docker', 'inspect', '-f', '{{.Image}}', output(*self.compose, 'ps', '-q', 'app'))

    def check(self, base, attempts=40):
        for i in range(attempts):
            try:
                for path, marker in [('/', b'</html>'), ('/sitemap.xml', b'<loc>'),
                                     ('/rss.xml', b'<channel>'), ('/login', b'_csrf')]:
                    with urlopen(base + path, timeout=5) as response:
                        if response.url != base + path or marker not in response.read():
                            raise ValueError('Unexpected response for ' + path)
                return
            except (OSError, ValueError) as error:
                if i == attempts-1:
                    raise RuntimeError('Health check failed: ' + base) from error
                time.sleep(2)

    def verify(self):
        self.check(f'http://127.0.0.1:{self.port}')
        if self.port == 8080:
            self.check('https://kuzbook.ru', 5)

    def update(self, candidate, revision):
        old = self.running_image()
        run('docker', 'tag', old, self.image + ':previous')
        size = int(output('du', '-sb', self.files).split()[0])
        database = int(output(*self.db, 'psql', '-U', 'books', '-Atc',
                              'select pg_database_size(current_database())'))
        if shutil.disk_usage(self.backups).free < size*2 + database*4 + 2**30:
            raise RuntimeError('Insufficient free space')
        self.verify()
        with tempfile.TemporaryDirectory(dir=self.backups) as folder:
            self.gate.touch(exist_ok=False)
            try:
                # Block new writes and allow in-flight uploads/backups to finish.
                time.sleep(2)
                if any((self.backups / f).exists() for f in ('.database','.partial','.restore')):
                    raise RuntimeError('Backup or restore is active')
                run(*self.compose, 'stop', '-t', '120', 'app')
                try:
                    snapshot = self.snapshot(Path(folder))
                except BaseException:
                    run(*self.compose, 'start', 'app')
                    self.verify()
                    raise
                try:
                    self.start(candidate)
                    self.verify()
                    (self.state / 'current').write_text(revision + '\n')
                except BaseException:
                    print('Candidate failed, restoring previous release', flush=True)
                    run(*self.compose, 'stop', '-t', '10', 'app')
                    self.restore(*snapshot)
                    self.start(old)
                    self.verify()
                    print('Rollback verified', flush=True)
                    raise
            finally:
                self.gate.unlink(missing_ok=True)
        try:
            rotate_deployments(self.backups, snapshot[0])
        except OSError as error:
            print('Backup rotation deferred:', error, flush=True)
        print('Deployment verified:', revision, flush=True)


def deploy(sha):
    if not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError('Expected commit SHA')
    os.chdir('/opt/mybooksite')
    site = Site('mybooksite', 8080)
    with (site.state / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run('git', 'fetch', '--depth=1', 'origin', 'refs/heads/main')
        if output('git', 'rev-parse', 'FETCH_HEAD') != sha:
            raise RuntimeError('Superseded by another commit')
        current = site.state / 'current'
        if current.exists() and current.read_text().strip() == sha:
            site.verify()
            return
        candidate = site.image + ':candidate'
        with tempfile.TemporaryFile() as context:
            run('git', 'archive', sha, 'Dockerfile', 'frontend', 'src', 'pom.xml', stdout=context)
            context.seek(0)
            run('docker', 'build', '--label', 'org.opencontainers.image.revision='+sha,
                '-t', candidate, '-', stdin=context, timeout=1200)
        if output('git', 'ls-remote', 'origin', 'refs/heads/main').split()[0] != sha:
            raise RuntimeError('Superseded during build')
        site.update(candidate, sha)


if __name__ == '__main__':
    os.umask(0o077)
    deploy(sys.argv[1])

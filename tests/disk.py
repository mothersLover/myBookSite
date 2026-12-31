"""Offline Yandex Disk contract test. Pass an extracted Spring Boot jar directory and a JDK 21 bin folder."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import threading
from urllib.parse import parse_qs,urlsplit

content=b'fixture zip'
digest=hashlib.sha256(content).hexdigest()
name='manual-1700000000000-'+digest+'.zip'
received=[]

class FakeDisk(BaseHTTPRequestHandler):
    def log_message(self,*args): pass

    def do_GET(self):
        assert self.headers['Authorization']=='OAuth dummy-test-token'
        uri=urlsplit(self.path)
        args=parse_qs(uri.query)
        if args['path']==['app:/']:
            data={'type':'dir'}
        else:
            assert args['path']==['app:/kuzbook-'+name]
            if uri.path.endswith('/upload'):
                data={'href':base+'/put'}
            else:
                data={'sha256':digest,'size':len(content)}
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_PUT(self):
        assert self.path=='/put' and 'Authorization' not in self.headers
        received.append(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(201 if len(received)==1 else 507)
        self.end_headers()

server=ThreadingHTTPServer(('127.0.0.1',0),FakeDisk)
base='http://127.0.0.1:'+str(server.server_port)
threading.Thread(target=server.serve_forever,daemon=True).start()
jar=Path(sys.argv[1]).resolve()/'BOOT-INF'
jdk=Path(sys.argv[2]).resolve()
source=Path('src/main/java/site/YandexDisk.java').read_text(encoding='utf8')
with tempfile.TemporaryDirectory() as tmp:
    # Only the disposable copy uses a local endpoint and temporary Windows storage.
    source=source.replace('https://cloud-api.yandex.net/v1/disk/resources',base)
    source=source.replace('if(!trusted(uri))','if(!uri.toString().equals("'+base+'/put"))')
    source=source.replace('private static final Path KEY','private static final Path ROOT=Path.of("."); private static final Path KEY')
    source=source.replace(',PosixFilePermissions.asFileAttribute(\n            PosixFilePermissions.fromString("rw-------"))','')
    root=Path(tmp)
    (root/name).write_bytes(content)
    (root/'YandexDisk.java').write_text(source,encoding='utf8')
    (root/'Check.java').write_text('''package site;
    public class Check {
        public static void main(String[] args) throws Exception {
            var disk=new YandexDisk(new com.fasterxml.jackson.databind.ObjectMapper());
            var file=java.nio.file.Path.of(args[0]);
            assert !YandexDisk.trusted(java.net.URI.create("https://yandex.net.example.org/upload"));
            assert YandexDisk.trusted(java.net.URI.create("https://uploader.disk.yandex.net/upload"));
            disk.configure("dummy-test-token");
            assert disk.connected();
            disk.upload(file);
            assert disk.copied(args[0]);
            try {disk.upload(file);throw new AssertionError();}
            catch(java.io.IOException expected){assert java.nio.file.Files.exists(file);}
            disk.configure("");
            assert !disk.connected();
        }
    }''',encoding='utf8')
    cp=os.pathsep.join(['.',str(jar/'classes'),str(jar/'lib'/'*')])
    subprocess.run([jdk/'javac','-cp',cp,'-d','.','Check.java','YandexDisk.java'],cwd=root,check=True)
    subprocess.run([jdk/'java','-ea','-cp',cp,'site.Check',name],cwd=root,check=True)
    assert received==[content,content]
server.shutdown()
print('PASS: connect, upload, SHA-256, full disk, local copy, disconnect')

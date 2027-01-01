"""Dry run the production retention function inside a temporary directory."""
from pathlib import Path
import tempfile
import sys
import types
if sys.platform=='win32':
    sys.modules['fcntl']=types.ModuleType('fcntl')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'deploy'))
from deploy import rotate_deployments

with tempfile.TemporaryDirectory() as path:
    root=Path(path)
    def archive(prefix,i):
        file=root/f"{prefix}-{1800000000000+i}-{'a'*64}.zip"
        file.write_bytes(b'fixture')
        return file
    keep=[archive(kind,0) for kind in ['daily','safety','manual']]
    batch=[archive('deploy',i) for i in range(6)]
    marker=root/('.'+batch[0].name+'.uploaded')
    marker.touch()
    rotate_deployments(root,batch[0])
    assert marker.exists() and all(p.exists() for p in batch)
    rotate_deployments(root,batch[-1])
    assert set(root.iterdir())==set(keep+batch[-3:])
    print('PASS: last three deployments only, all other archives preserved')

#!/usr/bin/env python3
"""Build and verify one unpublished Linux x64 portable candidate; no registry or CI changes."""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import shutil
import stat
import struct
import subprocess
import tarfile
import tempfile
import time
import tomllib
import zipfile


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def regular(path, limit):
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= limit,
            'Missing, linked or oversized package member')
    return path.read_bytes()


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--commit', required=True, help='Exact reviewed source commit')
parser.add_argument('--engine-sha256', required=True, help='Expected ordinal engine identity from reviewed checkout')
parser.add_argument('--source-archive', type=Path, help='Exact git archive ZIP when building an extracted source tree')
parser.add_argument('--archive-sha256', help='Expected SHA-256 of that reviewed ZIP')
parser.add_argument('--live', action='store_true', help='Also attempt the actual isolated browser demo, never disable sandbox')
args = parser.parse_args()
require(platform.system() == 'Linux' and platform.machine() == 'x86_64', 'Linux x64 host only')
require(re.fullmatch('[0-9a-f]{40}', args.commit) and re.fullmatch('[0-9a-f]{64}', args.engine_sha256), 'Invalid source pins')
root = Path(__file__).resolve().parent.parent
engine_paths = ['Cargo.toml', 'Cargo.lock'] + [p.relative_to(root).as_posix() for p in (root/'src').rglob('*') if p.is_file()]
require(not (root/'src').is_symlink() and all(not p.is_symlink() for p in (root/'src').rglob('*')), 'Linked engine source')
engine_paths.sort()
engine_sha = hashlib.sha256(''.join(f'{p} {sha(root/p)}\n' for p in engine_paths).encode()).hexdigest()
require(engine_sha == args.engine_sha256, 'Engine source pin mismatch')
portable_paths = {'README.md':'docs/portable-linux.md','LICENSE':'LICENSE','examples/errors.glint':'examples/errors.glint','examples/triage.glint':'examples/triage.glint','examples/mini-timeline.json':'examples/mini-timeline.json'}
reviewed = engine_paths + list(portable_paths.values()) + ['lab/bundle-unix.py']
archive_sha = None
if args.source_archive or args.archive_sha256:
    require(args.source_archive is not None and re.fullmatch('[0-9a-f]{64}', args.archive_sha256 or ''), 'Both archive and its pin are required')
    source_archive = args.source_archive.resolve(strict=True)
    require(source_archive.is_file() and sha(source_archive) == args.archive_sha256, 'Reviewed source archive mismatch')
    archive_sha = args.archive_sha256
    with zipfile.ZipFile(source_archive) as z:
        require(z.comment.decode('ascii') == args.commit, 'git archive commit marker mismatch')
        names = []
        for entry in z.infolist():
            p = PurePosixPath(entry.filename)
            require(not p.is_absolute() and '..' not in p.parts and not stat.S_ISLNK(entry.external_attr >> 16), 'Unsafe source archive member')
            if not entry.is_dir():
                names.append(entry.filename)
        require(len(names) == len(set(names)), 'Duplicate source archive members')
        require(sorted(n for n in names if n.startswith('src/') or n in ('Cargo.toml','Cargo.lock')) == engine_paths,
                'Engine files differ from reviewed archive')
        for name in reviewed:
            require(regular(root/name, 8*1024*1024) == z.read(name), 'Extracted reviewed member differs')
else:
    require((root/'.git').exists(), 'Supply reviewed git archive when no Git checkout is available')
    def git(*a): return subprocess.check_output(['git','-C',str(root),*a],text=True).strip()
    require(git('rev-parse','HEAD') == args.commit and not git('status','--porcelain','--untracked-files=all','--',*reviewed,'src'), 'Git source is not the exact clean commit')
    require(sorted(git('ls-files','--','Cargo.toml','Cargo.lock','src').splitlines()) == engine_paths, 'Untracked engine input')
    for name in reviewed:
        require((root/name).read_bytes() == subprocess.check_output(['git','-C',str(root),'show',args.commit+':'+name]), 'Reviewed member differs from Git')

version = tomllib.loads((root/'Cargo.toml').read_text())['package']['version']
compiler = subprocess.check_output(['rustc','-vV'],text=True)
require(compiler.startswith('rustc 1.100.1 ') and '\nhost: x86_64-unknown-linux-gnu\n' in compiler, 'Expected locked Rust 1.100.1 Linux x64 host')
output = root/'output'/'unix-release'
output.mkdir(parents=True,exist_ok=True)
require(output.resolve() == output and not output.is_symlink(), 'Linked output path')
base = output/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
base.mkdir()
# A native build from the verified source, not a pre-existing arbitrary ELF.
# The build cache belongs to this isolated package attempt and is removed after copying.
env = dict(os.environ)
env.pop('RUSTFLAGS',None);env.pop('CARGO_ENCODED_RUSTFLAGS',None)
cargo_home = Path(env.get('CARGO_HOME',Path.home()/'.cargo')).resolve()
rustup_home = Path(env.get('RUSTUP_HOME',Path.home()/'.rustup')).resolve()
env.update(CARGO_NET_OFFLINE='true',CARGO_BUILD_JOBS='2')
remap = [f'--remap-path-prefix={root}=.',f'--remap-path-prefix={cargo_home}=/cargo',f'--remap-path-prefix={rustup_home}=/rustup']
with tempfile.TemporaryDirectory(prefix='build-',dir=base) as temp:
    env['CARGO_TARGET_DIR'] = temp
    env['CARGO_ENCODED_RUSTFLAGS'] = '\x1f'.join(remap + [f'--remap-path-prefix={temp}=/build'])
    metadata = json.loads(subprocess.check_output(['cargo','metadata','--locked','--offline','--format-version','1','--filter-platform','x86_64-unknown-linux-gnu'],cwd=root,env=env))
    start=time.monotonic()
    subprocess.run(['cargo','build','--locked','--offline','--release'],cwd=root,env=env,check=True,timeout=600)
    build_ms=round((time.monotonic()-start)*1000,3)
    binary = regular(Path(temp)/'release'/'traceglint',9_999_999)
require(binary[:6] == b'\x7fELF\x02\x01' and struct.unpack_from('<H',binary,18)[0] == 62,'Not an x86-64 little-endian ELF')
for path in [root,cargo_home,rustup_home,Path.home()]:
    require(str(path).encode() not in binary, 'Build leaked a local path')
native_sha=hashlib.sha256(binary).hexdigest()
notice=[b'Third-party notices: locked Linux x64 Cargo graph (including build-only inputs). TraceGlint is MIT; dependencies retain their terms. Browser and Node, Playwright and test-only packages are not bundled.\n']
notice_count=0
for pkg in sorted(metadata['packages'],key=lambda p:(p['name'],p['version'])):
    if pkg['name']=='traceglint': continue
    require(pkg.get('license'), 'Missing SPDX for locked package')
    parent=Path(pkg['manifest_path']).parent
    files=[p for p in parent.iterdir() if p.is_file() and re.match(r'^(COPYING|LICENSE|LICENCE|NOTICE)([.-]|$)',p.name,re.I)]
    for sub in parent.iterdir():
        if sub.is_dir() and re.fullmatch(r'licenses?|notices',sub.name,re.I):
            require(not sub.is_symlink(),'Linked license directory')
            files += [p for p in sub.rglob('*') if p.is_file()]
    require(files,'Missing locked-package license text')
    notice.append(f"\n===== {pkg['name']} {pkg['version']} | {pkg['license']} =====\n".encode())
    for p in sorted(set(files)):
        require(p.resolve()==p and not p.is_symlink(),'Linked license member')
        notice.append(p.relative_to(parent).as_posix().encode()+b'\n'+regular(p,2*1024*1024)+b'\n')
    notice_count+=1
members={name:regular(root/source,8*1024*1024) for name,source in portable_paths.items()}
members.update({'traceglint':binary,'THIRD-PARTY-NOTICES.txt':b''.join(notice)})
artifact=base/'traceglint-linux-x64.tar.gz'
# Deterministic member order, timestamps, permissions and no owner/local pathname.
with artifact.open('xb') as raw, gzip.GzipFile(filename='',mode='wb',fileobj=raw,mtime=0) as gz, tarfile.open(mode='w',fileobj=gz,format=tarfile.USTAR_FORMAT) as tar:
    import io
    for name,content in sorted(members.items()):
        entry=tarfile.TarInfo(name);entry.size=len(content);entry.mode=0o755 if name=='traceglint' else 0o644;entry.mtime=0
        tar.addfile(entry,io.BytesIO(content))

# Verify every byte/mode and exercise a fresh extracted copy with a normal
# small system PATH, isolated HOME/TMPDIR, no Rust/Node dependency.
with tempfile.TemporaryDirectory(prefix='fresh portable ',dir=base) as temporary:
    fresh=Path(temporary)
    with tarfile.open(artifact,'r:gz') as tar:
        entries=tar.getmembers()
        require(len(entries)==len(members) and {e.name for e in entries}==set(members),'Archive member mismatch')
        for entry in entries:
            require(entry.isfile() and entry.mode==(0o755 if entry.name=='traceglint' else 0o644),'Archive type or mode mismatch')
            data=tar.extractfile(entry).read()
            require(data==members[entry.name],'Archive byte mismatch')
            target=fresh/entry.name
            target.parent.mkdir(parents=True,exist_ok=True)
            target.write_bytes(data);target.chmod(entry.mode)
    home=fresh/'home';tmp=fresh/'tmp';empty_path=fresh/'empty PATH';home.mkdir();tmp.mkdir();empty_path.mkdir()
    shell={'PATH':str(empty_path),'HOME':str(home),'TMPDIR':str(tmp),'XDG_CONFIG_HOME':str(home/'config'),'XDG_CACHE_HOME':str(home/'cache')}
    exe=fresh/'traceglint'
    require(os.access(exe,os.X_OK) and sha(exe)==native_sha,'Extracted native identity mismatch')
    def invoke(*command):
        p=subprocess.run([str(exe),*command],cwd=fresh,env=shell,capture_output=True,text=True,timeout=45)
        return p,json.loads(p.stdout)
    code,v=invoke('--version');require(code.returncode==0 and v['version']==version,'Version differs from Cargo.toml')
    t=time.monotonic();code,doctor=invoke('doctor');doctor_ms=round((time.monotonic()-t)*1000,3)
    require(code.returncode==0 and doctor['status']=='ok' and doctor['schema']=='traceglint.doctor.v1' and doctor['version']==version,'Portable doctor failed')
    require(doctor['platform']['os']=='linux' and doctor['platform']['arch']=='x86_64' and doctor['binary']=={'sha256':native_sha,'bytes':len(binary)},'Portable self identity incorrect')
    require(doctor['sessionInspected'] is False and doctor['externalNetworkUsed'] is False and doctor['chrome']['launchTested'] is False,'Unexpected doctor scope')
    code,timeline=invoke('trace-window',str(fresh/'examples/mini-timeline.json'),'1','7','1000','1100')
    require(code.returncode==0 and timeline['observedInstrumentedWallUnionUs']==80,'Portable offline timeline wall oracle')
    self_rows=[r for r in timeline['instrumentedCost'] if r['type']=='RunTask']
    require(len(self_rows)==1 and self_rows[0]['instrumentedSelfUs']==45,'Portable offline self time oracle')
    verification={'doctor':True,'doctorMs':doctor_ms,'offlineTimeline':{'wallUnionUs':80,'runTaskSelfUs':45},'noRustOrNodeOnPath':shutil.which('rustc',path=shell['PATH']) is None and shutil.which('node',path=shell['PATH']) is None,'scope':'fresh portable executable and offline fixture; not live browser qualification'}
    require(verification['noRustOrNodeOnPath'],'Offline smoke unexpectedly has Rust or Node on PATH')
    live={'status':'not-requested'}
    if args.live:
        shell['PATH']='/usr/bin:/bin'
        if os.geteuid()==0:
            live={'status':'not-tested','reason':'nonroot-required'}
        elif doctor['chrome']['systemExecutableFound'] is not True:
            live={'status':'not-tested','reason':'documented-system-Chromium-not-found'}
        else:
            p,demo=invoke('demo')
            if p.returncode:
                # Capture only the stable public error code/phase, not raw error paths.
                error=demo.get('error',{});err=error.get('code')
                live={'status':'failed','exitCode':p.returncode,'code':err if isinstance(err,str) and re.fullmatch('[A-Z_]{1,40}',err) else 'UNKNOWN'}
            else:
                b=demo['result']['before'];a=demo['result']['after'];z=demo['result']['independentReload']
                require(b['observed']=={'requests':1,'httpStatus':409,'warnings':1} and b['independentApp']=={'saveAttempts':1,'storedRecords':0,'visibleState':'Conflict: not saved'},'Live failure oracle')
                require(a['observed']=={'requests':1,'httpStatus':204,'warnings':0} and a['independentApp']=={'saveAttempts':2,'storedRecords':1,'visibleState':'Saved'},'Live retest oracle')
                require(z=={'documentLoads':2,'storedRecords':1,'visibleState':'Saved'} and demo['cleanup']=={'fixtureStopped':True,'privateBrowserClosed':True,'temporaryProfileRemoved':True},'Live reload/cleanup oracle')
                require(not list(tmp.glob('traceglint-profile-*')),'Owned temporary profile remains')
                live={'status':'passed','before':409,'after':204,'persistedAndReloaded':True,'scope':'isolated actual demo only; not all browsers or OS versions'}
manifest={'schema':'traceglint.unix-development-candidate.v1','version':version,'releaseTag':None,'unsigned':True,'platform':'linux-x64','nativeBuild':{'schema':'traceglint.native-build.v1','platform':'linux-x64','nativeSourceCommit':args.commit,'engineSourceSha256':engine_sha,'engineSourceSha256Ordinal':engine_sha,'engineSourceOrder':'ordinal-v1','nativeSHA256':native_sha,'nativeBytes':len(binary),'sourceArchiveSHA256':archive_sha,'rustc':compiler.splitlines()[0],'buildMs':build_ms},'archive':{'file':artifact.name,'sha256':sha(artifact),'bytes':artifact.stat().st_size,'verifiedMembers':len(members)},'noticePackages':notice_count,'verification':verification,'liveBrowserSmoke':live}
(base/'SHA256SUMS.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'directory':str(base),'manifest':manifest},indent=2))
if args.live and live['status']!='passed':
    raise SystemExit(5)  # leave the verified offline archive and honest qualification record

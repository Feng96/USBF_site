"""Exercise a published desktop installer and the checked-out website on a disposable host."""
from __future__ import annotations

import argparse
from contextlib import contextmanager, nullcontext
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import platform
from queue import Empty, Queue
import re
import shutil
import socket
import subprocess
import sys
import tempfile
from threading import Thread
import time
import urllib.request
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def materialize_package(work: Path, details: dict, tag: str, asset: Path | None) -> Path:
    url = details['url']
    if not url.startswith(f'https://github.com/Feng96/USBF_site/releases/download/{tag}/'):
        raise ValueError('Expected a published USBF release asset.')
    package = asset or work / url.rsplit('/', 1)[1]
    if asset is None:
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=90) as response, package.open('wb') as output:
                    shutil.copyfileobj(response, output, 1024 * 1024)
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(3)
    digest = hashlib.sha256()
    with package.open('rb') as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(part)
    if package.stat().st_size != details['bytes'] or digest.hexdigest() != details['sha256']:
        raise ValueError('Published package bytes or SHA256 differ from the manifest.')
    return package.resolve()


def install(package: Path, workspace: Path, work: Path) -> Path:
    system = platform.system()
    if system == 'Darwin':
        mount = work / 'mounted'
        mount.mkdir()
        subprocess.run(['hdiutil','attach',str(package),'-mountpoint',str(mount),'-nobrowse','-quiet'], check=True, timeout=120)
        try:
            subprocess.run([str(mount/'USBFEngine.app/Contents/MacOS/USBFEngine'),'--install','--workspace',str(workspace),'--no-start'], check=True, timeout=300)
        finally:
            sys.path.insert(0, str(ROOT / 'desktop-engine'))
            from ci_check import detach_image
            detach_image(mount)
    elif system == 'Windows':
        # NSIS requires quotation around the value, including workspaces with spaces.
        subprocess.run(f'"{package}" /WORKSPACE="{workspace}"', check=True, timeout=300)
    else:
        subprocess.run(['sh',str(package),'--workspace',str(workspace),'--no-start'], check=True, timeout=300)
    receipt = json.loads((workspace / 'Engine/install-receipt.json').read_text('utf-8'))
    if receipt['installed'] is not True:
        raise RuntimeError('Installer did not record successful installation.')
    executable = (workspace / receipt['executable']).resolve()
    executable.relative_to(workspace)
    return executable


def desktop_pixels():
    if os.name == 'nt':
        from ctypes import windll, wintypes
        from PIL import ImageGrab
        user = windll.user32
        user.SetProcessDPIAware()
        user.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
        user.FindWindowW.restype = wintypes.HWND
        window = user.FindWindowW(None, 'USBF local engine')
        if not window:
            return None
        buffer = io.BytesIO()
        # Capture the exact engine window even if another runner window overlaps it.
        ImageGrab.grab(window=window).save(buffer, 'PNG')
        return buffer.getvalue()
    with tempfile.TemporaryDirectory() as folder:
        image = Path(folder) / 'desktop.png'
        result = subprocess.run(['screencapture','-x','-t','png',str(image)], capture_output=True, timeout=10)
        if result.returncode == 0 and image.is_file():
            return image.read_bytes()
    return None


def desktop_code(process) -> str:
    vision = os.environ.get('USBF_MAC_WINDOW_CHECK') if platform.system() == 'Darwin' else None
    ocr = vision or shutil.which('tesseract')
    if not ocr and os.name == 'nt':
        candidate = Path(os.environ['ProgramFiles']) / 'Tesseract-OCR/tesseract.exe'
        if candidate.is_file():
            ocr = str(candidate)
    if not ocr:
        raise RuntimeError('The desktop display reader is unavailable.')
    reader = [ocr] if vision else [ocr, 'stdin', 'stdout', '--psm', '11']
    deadline = time.monotonic() + 65
    while process.poll() is None and time.monotonic() < deadline:
        pixels = desktop_pixels()
        if pixels:
            result = subprocess.run(reader, input=pixels, capture_output=True, timeout=12)
            # Read only a standalone eight-digit line in the visible desktop application.
            codes = re.findall(r'^\s*(\d{8})\s*$', result.stdout.decode('utf-8',errors='replace'), re.M)
            if len(set(codes)) == 1:
                return codes[0]
        time.sleep(1)
    raise RuntimeError('The released desktop GUI did not display a readable pairing code on this runner.')


def stop(process):
    if process.poll() is None:
        process.terminate()
    try:
        process.wait(timeout=20)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=10)


@contextmanager
def service(executable, workspace, origin):
    with socket.socket() as probe:
        probe.bind(('127.0.0.1',0))
        port = probe.getsockname()[1]
    args = [str(executable),'--workspace',str(workspace),'--port',str(port),'--language','en','--allow-origin',origin]
    engine = None
    code = None
    try:
        if os.name != 'nt':
            engine = subprocess.Popen([*args,'--headless'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            lines = Queue()
            # A disabled console must not block a windowed macOS build indefinitely.
            def read_line(stream):
                lines.put(stream.readline())
            Thread(target=read_line,args=(engine.stdout,),daemon=True).start()
            try:
                line = lines.get(timeout=45)
                code = json.loads(line)['pairingCode'] if line else None
            except (Empty,ValueError,KeyError):
                code = None
            if not code:
                stop(engine)
                if platform.system() != 'Darwin':
                    raise RuntimeError('The installed Linux executable did not emit its local pairing code.')
        if code is None:
            engine = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            code = desktop_code(engine)
        if not isinstance(code,str) or not re.fullmatch(r'\d{8}',code):
            raise RuntimeError('The released engine supplied an invalid pairing-code format.')
        yield {'endpoint':f'http://127.0.0.1:{port}','code':code}
    finally:
        if engine is not None:
            stop(engine)


class SiteHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def checkout_site():
    httpd = ThreadingHTTPServer(('127.0.0.1',0), partial(SiteHandler,directory=str(ROOT)))
    thread = Thread(target=httpd.serve_forever,daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{httpd.server_port}'
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5)


def fixture(workspace):
    features = []
    for i, name in enumerate(['sample-a','sample-b','sample-c']):
        x, y = -77.04 + i*.001, 38.91
        ring = [[x,y],[x+.0001,y],[x+.0001,y+.0001],[x,y+.0001],[x,y]]
        features.append({'type':'Feature','properties':{'source_id':name,'height_m':i*8},
                         'geometry':{'type':'Polygon','coordinates':[ring]}})
    (workspace/'Files/acceptance-buildings.geojson').write_text(json.dumps({'type':'FeatureCollection','features':features}), encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', required=True)
    parser.add_argument('--site', choices=['checkout','production'], default='checkout')
    parser.add_argument('--browser', choices=['chromium','msedge','webkit'], required=True)
    parser.add_argument('--work', type=Path, required=True, help='New directory for this run on the disposable runner.')
    parser.add_argument('--receipt', type=Path, required=True)
    parser.add_argument('--asset', type=Path, help='Use an already downloaded asset after verifying it against the release manifest.')
    args = parser.parse_args()
    work = args.work.resolve()
    work.mkdir(parents=True,exist_ok=False)
    workspace = work/'USBF acceptance workspace'
    manifest = json.loads((ROOT/'data/engine-releases.json').read_text('utf-8'))
    details = manifest['platforms'][args.target]
    receipt = {'revision':os.environ.get('GITHUB_SHA'),'os':platform.platform(),'platform':args.target,
               'website':args.site,'release':manifest['tag'],'assetSha256':details['sha256'],'browser':args.browser,'passed':False,'phases':[]}
    try:
        package = materialize_package(work, details, manifest['tag'], args.asset)
        executable = install(package, workspace, work)
        receipt['installed'] = True
        fixture(workspace)
        identities = []
        production = 'https://feng96.github.io/USBF_site/'
        if args.site == 'production':
            # Windows checkout may use CRLF. Pages serves the bytes in Git.
            for name, field in [('index.html', 'websiteIndexSha256'),
                                ('data/engine-releases.json', 'websiteReleaseManifestSha256')]:
                expected = subprocess.check_output(['git','cat-file','blob','HEAD:'+name],cwd=ROOT)
                receipt[field] = hashlib.sha256(expected).hexdigest()
                for attempt in range(8):
                    request = urllib.request.Request(production+name+'?verify='+receipt[field][:16]+'-'+str(attempt),headers={'Cache-Control':'no-cache'})
                    with urllib.request.urlopen(request,timeout=30) as response:
                        if response.read() == expected:
                            break
                    time.sleep(8)
                else:
                    raise RuntimeError('The deployed '+name+' differs from this workflow revision.')
        with (checkout_site() if args.site == 'checkout' else nullcontext(production)) as site:
            parts = urlsplit(site)
            origin = parts.scheme+'://'+parts.netloc
            for phase in ['create','resume']:
                report = work/(phase+'.json')
                with service(executable,workspace,origin) as pair:
                    command = [os.environ.get('USBF_TEST_NODE','node'),str(ROOT/'tools/published-engine-journey.cjs'),phase,args.browser,site,str(work/'browser-profile'),str(report)]
                    result = subprocess.run(command, input=json.dumps({**pair,'releaseVersion':manifest['version']}),text=True,timeout=360)
                if not report.is_file():
                    raise RuntimeError('The browser produced no acceptance receipt.')
                data = json.loads(report.read_text('utf-8'))
                identity = data.pop('identity',None)
                receipt['phases'].append(data)
                result.check_returncode()
                if data.get('outcome') == 'browser-only-webkit-loopback-blocked':
                    assert args.site == 'production' and args.browser == 'webkit' and phase == 'create' and not identity
                    receipt.update(passed=True, nativeJourneyPassed=False, outcome=data['outcome'])
                    return
                identities.append(identity)
        assert len(identities) == 2 and identities[0] and identities[0] == identities[1], 'Restored Project must open the identical native workspace, job, file and checksum.'
        receipt.update(passed=True, nativeJourneyPassed=True, outcome='completed-native-journey')
    finally:
        args.receipt.write_text(json.dumps(receipt,indent=2)+'\n', encoding='utf-8')


if __name__ == '__main__':
    main()

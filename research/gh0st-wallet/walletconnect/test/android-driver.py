"""UI driver for the project's disposable Android emulator, with no payment credentials."""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

serial = os.environ.get('GH0ST_WC_TEST_SERIAL', '')
if not re.fullmatch(r'emulator-\d+', serial):
    raise SystemExit('Select an Android test emulator in GH0ST_WC_TEST_SERIAL.')
base = [os.environ.get('ADB', 'adb'), '-P', os.environ.get('GH0ST_WC_TEST_ADB_PORT','5037'), '-s', serial]

def adb(*args):
    cmd = subprocess.run(base + list(args), stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=18)
    if cmd.returncode:
        raise RuntimeError('Test emulator command failed.')
    return cmd.stdout.strip()

if adb('shell', 'getprop', 'ro.kernel.qemu') != '1':
    raise SystemExit('An Android test emulator is required.')
if not adb('shell', 'pm', 'path', 'fyi.gh0st.wallet').startswith('package:'):
    raise SystemExit('Install the development APK on this disposable emulator first.')

def node(label):
    for _ in range(18):
        adb('shell', 'uiautomator', 'dump', '/data/local/tmp/wc-consent.xml')
        rows = ET.fromstring(adb('shell', 'cat', '/data/local/tmp/wc-consent.xml'))
        for n in rows.iter('node'):
            if n.get('text') == label:
                return n
        time.sleep(0.25)
    raise RuntimeError('The expected test UI did not appear: '+label)

def tap(label):
    n = node(label)
    left, top, right, bottom = map(int, re.findall(r'\d+',n.attrib['bounds']))
    adb('shell','input','tap',str((left+right)//2),str((top+bottom)//2))

if sys.argv[1] == 'open':
    uri = sys.stdin.read().strip()
    if not re.fullmatch(r'wc:[a-f0-9]{64}@2\?[A-Za-z0-9%&=.,_-]+', uri):
        raise SystemExit('Expected a test pairing URI.')
    # Android shell joins arguments. Quoting keeps URI parameters in the same argument.
    adb('shell','am','start','-W','-a','android.intent.action.VIEW','-d',"'"+uri+"'",'-n','fyi.gh0st.wallet/.WalletActivity')
    tap('Review pairing')
    print('Native pairing link reviewed.')
elif sys.argv[1] == 'wait':
    node('Connected')
    node('https://gh0st.fyi')
    node('Connection request')
    print('Native Android WebView received the independent dapp proposal via public relay.')
else:
    raise SystemExit('Unknown fixture action.')

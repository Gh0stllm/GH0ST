"""Build the wallet's offline lookup table from the pinned official PhishDestroy feeds."""
import argparse
import datetime
import hashlib
import json
import re
import struct
from pathlib import Path

parser = argparse.ArgumentParser()
for name in ('curated', 'community', 'allow', 'timestamp', 'output'):
    parser.add_argument('--'+name, required=True)
args = parser.parse_args()
entries = {}
def add(host, flag):
    host = host.strip().lower().lstrip('.')
    if not re.fullmatch(r'[a-z0-9.-]{1,253}', host):
        return
    fingerprint = hashlib.sha256(host.encode('ascii')).digest()[:16]
    entries[fingerprint] = entries.get(fingerprint, 0) | flag

for path, flag in [(args.curated, 1), (args.community, 2)]:
    with open(path, encoding='utf-8') as feed:
        for host in feed:
            add(host, flag)
for host in json.loads(Path(args.allow).read_text()):
    add(host, 4)
stamp = int(datetime.datetime.fromisoformat(args.timestamp.replace('Z', '+00:00')).timestamp())
with open(args.output, 'wb') as out:
    out.write(struct.pack('>4sQI', b'GPD1', stamp, len(entries)))
    for digest, flags in sorted(entries.items()):
        out.write(digest + bytes([flags]))
print(len(entries),'distinct entries')

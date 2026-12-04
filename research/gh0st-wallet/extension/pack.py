"""Build the downloadable Chrome package from the reviewed static extension."""
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent
source = root / "unpacked"
chunks = sorted(p.name for p in source.iterdir() if re.fullmatch(r"shared-[A-Z0-9]{8}\.js", p.name))
if not chunks:
    raise SystemExit("Build the extension before packaging.")
files = sorted(["optics.css", "optics.js", "lens-pill.webp", "lens-panel.webp", "landing-logo.js", "launch.js", "licenses.txt", "manifest.json", "popup.html", "popup.js",
                "home.js", *chunks, "wallet-320.webp", "space-grotesk.ttf", "swap.css", "swap.js", "swap.html", "wallet.css", "wallet.html", "wallet.js",
                *[f"wallet-{size}.png" for size in (16, 32, 48, 128)]])
if sorted(path.name for path in source.iterdir()) != files:
    raise SystemExit("Unexpected files in the unpacked extension.")
output = root / "gh0st-wallet-chrome-robinhood.zip"
with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
    for name in files:
        item = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
        item.external_attr = 0o100644 << 16
        archive.writestr(item, (source / name).read_bytes(), ZIP_DEFLATED, compresslevel=9)
print(output.name)

#!/usr/bin/env bash
# Only for the disposable Playwright Noble x64 CI container.
set -euo pipefail
lib=/usr/lib/x86_64-linux-gnu
if [[ -e "$lib/libjxl.so.0.8" ]]; then exit 0; fi
cd "$(mktemp -d)"
curl -fsSL --retry 3 --max-time 90 \
  https://conda.anaconda.org/conda-forge/linux-64/libjxl-0.8.2-h5b01ea3_2.conda -o libjxl.conda
echo 'c8f1454a0db1b6b8a9ac0f05746f048c79266fba0ceefb275b4991114eefcbd8  libjxl.conda' | sha256sum -c -
python3 -m zipfile -e libjxl.conda .
node -e 'process.stdout.write(require("node:zlib").zstdDecompressSync(require("node:fs").readFileSync(process.argv[1])))' pkg-*.tar.zst |
  tar --no-same-owner -xf - -C "$lib" --strip-components=1 --wildcards 'lib/libjxl.so.0.8*'
test -f "$lib/libjxl.so.0.8"

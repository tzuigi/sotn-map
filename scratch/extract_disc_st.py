"""Extract stage overlay BINs from the raw PS1 disc image (ISO9660, mode2)."""

import os
import struct

DISC = r'C:\Users\A\Downloads\3ds-update\sotn-ultimate\result\SOTN Ultimate (PS1 Version) v1.5.bin'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scratch', 'disc_st')
os.makedirs(OUT, exist_ok=True)

SECTOR = 2352
OFFSET = 24
LOGICAL = 2048

data = open(DISC, 'rb').read()
print('disc bytes', len(data), 'sectors', len(data) // SECTOR, 'remainder', len(data) % SECTOR)


def logical_sector(n):
    start = n * SECTOR + OFFSET
    return data[start:start + LOGICAL]


def read_extent(extent, size):
    out = b''
    remaining = size
    sector = extent
    while remaining > 0:
        chunk = logical_sector(sector)
        take = min(remaining, LOGICAL)
        out += chunk[:take]
        remaining -= take
        sector += 1
    return out


def parse_dir(extent, size):
    raw = read_extent(extent, size)
    entries = []
    pos = 0
    while pos < len(raw):
        rec_len = raw[pos]
        if rec_len == 0:
            pos += LOGICAL - (pos % LOGICAL)
            continue
        rec = raw[pos:pos + rec_len]
        ext_attr = rec[1]
        extent = struct.unpack_from('<I', rec, 2)[0]
        size = struct.unpack_from('<I', rec, 10)[0]
        flags = rec[25]
        name_len = rec[32]
        name = rec[33:33 + name_len].decode('ascii', 'ignore')
        entries.append((name, extent, size, flags))
        pos += rec_len
    return entries


pvd = logical_sector(16)
root_extent, root_size = struct.unpack_from('<I', pvd, 156 + 2)[0], struct.unpack_from('<I', pvd, 156 + 10)[0]
root = parse_dir(root_extent, root_size)
for name, ext, size, flags in root:
    print('root:', name, ext, size, flags)

st = next(e for e in root if e[0] == 'ST')
print('ST dir at extent', st[1], st[2])
stage_dirs = parse_dir(st[1], st[2])
for name, ext, size, flags in stage_dirs:
    print('ST/', name, ext, size, 'dir' if flags & 2 else 'file')

extracted = []
for name, ext, size, flags in stage_dirs:
    if not (flags & 2):
        continue
    for fname, fext, fsize, fflags in parse_dir(ext, size):
        clean = fname.split(';')[0]
        if clean.endswith('.BIN') and not clean.startswith('F_') and not clean.startswith('SD_'):
            payload = read_extent(fext, fsize)
            target = os.path.join(OUT, clean)
            open(target, 'wb').write(payload)
            extracted.append((clean, fsize))
            print('extracted', clean, fsize)

print('total stage BINs:', len(extracted))

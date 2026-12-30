#!/usr/bin/env node
// Fire Sharker — Deterministic App Icon & Favicon Builder.
//
// Reads the committed master icon sources in `assets/ui/icon/`:
//   - `assets/ui/icon/icon-1024.png`          (1024x1024 RGBA rounded-square emblem)
//   - `assets/ui/icon/icon-maskable-1024.png` (1024x1024 opaque full-bleed safe-zone emblem)
//   - `assets/ui/icon/icon.svg`               (scalable vector favicon twin)
//
// And deterministically emits every web, PWA, workspace-discovery, and Tauri v2 desktop icon:
//   - `public/favicon.svg`, `public/favicon.ico`, `public/favicon.png`,
//     `public/favicon-16x16.png`, `public/favicon-32x32.png`,
//     `public/apple-touch-icon.png`, `public/icon-192.png`,
//     `public/icon-512.png`, `public/icon-512-maskable.png`
//   - `src-tauri/icons/32x32.png`, `64x64.png`, `128x128.png`, `128x128@2x.png`,
//     `icon.png`, `icon.ico`, `icon.icns`

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MASTER_DIR = resolve(REPO_ROOT, 'assets/ui/icon');
const PUBLIC_DIR = resolve(REPO_ROOT, 'public');
const TAURI_ICONS_DIR = resolve(REPO_ROOT, 'src-tauri/icons');

const MASTER_RGBA = resolve(MASTER_DIR, 'icon-1024.png');
const MASTER_MASKABLE = resolve(MASTER_DIR, 'icon-maskable-1024.png');
const MASTER_SVG = resolve(MASTER_DIR, 'icon.svg');

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
for (const req of [MASTER_RGBA, MASTER_MASKABLE, MASTER_SVG]) {
  if (!existsSync(req)) {
    throw new Error(`Missing master icon asset: ${req}`);
  }
}

mkdirSync(PUBLIC_DIR, { recursive: true });
mkdirSync(TAURI_ICONS_DIR, { recursive: true });

// 1. Sync vector favicon verbatim to `public/favicon.svg`.
copyFileSync(MASTER_SVG, resolve(PUBLIC_DIR, 'favicon.svg'));

// 2. Generate all raster PNGs, multi-size ICO containers, and macOS ICNS via Pillow.
const py = `
import io
import pathlib
import struct
import sys
from PIL import Image

master_rgba = Image.open(sys.argv[1]).convert("RGBA")
master_maskable = Image.open(sys.argv[2]).convert("RGB")
public_dir = pathlib.Path(sys.argv[3])
tauri_dir = pathlib.Path(sys.argv[4])

assert master_rgba.size == (1024, 1024), f"Expected 1024x1024 RGBA master, got {master_rgba.size}"
assert master_maskable.size == (1024, 1024), f"Expected 1024x1024 maskable master, got {master_maskable.size}"

def png_bytes(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True, compress_level=9)
    return buf.getvalue()

def save_resized(src: Image.Image, size: int, dest: pathlib.Path) -> bytes:
    out = src if src.size == (size, size) else src.resize((size, size), Image.Resampling.LANCZOS)
    raw = png_bytes(out)
    dest.write_bytes(raw)
    return raw

def write_ico(dest: pathlib.Path, frames: list[tuple[int, bytes]]) -> None:
    # Standard PNG-compressed ICO container (supported by Windows Vista+, all browsers, Tauri).
    count = len(frames)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    directory = bytearray()
    payload = bytearray()
    for size, data in frames:
        dim = 0 if size >= 256 else size
        directory.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    dest.write_bytes(header + bytes(directory) + bytes(payload))

def macos_padded(src: Image.Image, size: int, fill_ratio: float = 0.86) -> Image.Image:
    # Apple HIG Big Sur+ squircle dock optical margin (~86% badge inside transparent canvas).
    inner = max(1, round(size * fill_ratio))
    resized = src.resize((inner, inner), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pad = (size - inner) // 2
    canvas.alpha_composite(resized, (pad, pad))
    return canvas

def write_icns(dest: pathlib.Path, chunks: list[tuple[bytes, bytes]]) -> None:
    body = bytearray()
    for tag, data in chunks:
        assert len(tag) == 4
        body.extend(tag)
        body.extend(struct.pack(">I", 8 + len(data)))
        body.extend(data)
    dest.write_bytes(b"icns" + struct.pack(">I", 8 + len(body)) + bytes(body))

# --- Web / Vite / GitHub Pages / PWA (public/) ---
p16 = save_resized(master_rgba, 16, public_dir / "favicon-16x16.png")
p32 = save_resized(master_rgba, 32, public_dir / "favicon-32x32.png")
p48 = png_bytes(master_rgba.resize((48, 48), Image.Resampling.LANCZOS))
save_resized(master_rgba, 256, public_dir / "favicon.png")
write_ico(public_dir / "favicon.ico", [(16, p16), (32, p32), (48, p48)])

save_resized(master_maskable, 180, public_dir / "apple-touch-icon.png")
save_resized(master_rgba, 192, public_dir / "icon-192.png")
save_resized(master_rgba, 512, public_dir / "icon-512.png")
save_resized(master_maskable, 512, public_dir / "icon-512-maskable.png")

# --- Tauri v2 Desktop App (src-tauri/icons/) ---
save_resized(master_rgba, 32, tauri_dir / "32x32.png")
save_resized(master_rgba, 64, tauri_dir / "64x64.png")
save_resized(master_rgba, 128, tauri_dir / "128x128.png")
p256 = save_resized(master_rgba, 256, tauri_dir / "128x128@2x.png")
save_resized(master_rgba, 512, tauri_dir / "icon.png")

ico_sizes = [16, 24, 32, 48, 64, 128, 256]
tauri_ico_frames = [
    (s, png_bytes(master_rgba.resize((s, s), Image.Resampling.LANCZOS)))
    for s in ico_sizes
]
write_ico(tauri_dir / "icon.ico", tauri_ico_frames)

icns_specs = [
    (b"icp4", 16),
    (b"icp5", 32),
    (b"icp6", 64),
    (b"ic07", 128),
    (b"ic08", 256),
    (b"ic09", 512),
    (b"ic10", 1024),
]
# For tiny 16px & 32px macOS list icons use full-bleed badge; for >=64px apply Apple HIG dock margin.
icns_chunks = [
    (tag, png_bytes(master_rgba.resize((sz, sz), Image.Resampling.LANCZOS) if sz <= 32 else macos_padded(master_rgba, sz)))
    for tag, sz in icns_specs
]
write_icns(tauri_dir / "icon.icns", icns_chunks)

print("Generated all web, PWA, and Tauri v2 icons successfully.")
`;

execFileSync('python3', ['-c', py, MASTER_RGBA, MASTER_MASKABLE, PUBLIC_DIR, TAURI_ICONS_DIR], {
  stdio: 'inherit',
});
}

#!/usr/bin/env python3
"""Draw PWA icons and a tiny EXIF fixture from src/config/brand.ts colors."""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image, ImageDraw
import piexif

ROOT = Path(__file__).resolve().parents[1]
BRAND = (ROOT / "src" / "config" / "brand.ts").read_text()
PUBLIC = ROOT / "public"
FIXTURE = ROOT / "src" / "lib" / "fixtures"
PUBLIC.mkdir(exist_ok=True)
FIXTURE.mkdir(parents=True, exist_ok=True)


def field(name: str) -> str:
    match = re.search(rf"\b{name}:\s*'(#[0-9a-fA-F]+)'", BRAND)
    if not match:
        raise SystemExit(f"missing color {name}")
    return match.group(1)


GOLD = field("gold")
BG = field("background")
DEEP = field("backgroundDeep")


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.removeprefix("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def draw_camera(base: Image.Image, scale: float, color: tuple[int, int, int]) -> None:
    draw = ImageDraw.Draw(base)
    width, height = base.size
    cx, cy = width / 2, height / 2 + 2 * scale
    body_w, body_h = 46 * scale, 32 * scale
    x0, y0 = cx - body_w / 2, cy - body_h / 2
    stroke = max(2, int(round(3.2 * scale)))
    draw.rounded_rectangle([x0, y0, x0 + body_w, y0 + body_h], radius=7 * scale, outline=color, width=stroke)
    radius = 9.5 * scale
    draw.ellipse([cx - radius, cy + scale - radius, cx + radius, cy + scale + radius], outline=color, width=stroke)
    bump_w, bump_h = 16 * scale, 7 * scale
    draw.rounded_rectangle(
        [cx - bump_w / 2, y0 - bump_h + scale, cx + bump_w / 2, y0 + 2 * scale],
        radius=2 * scale,
        outline=color,
        width=stroke,
    )


def icon(size: int, padding: float, filename: str) -> None:
    image = Image.new("RGB", (size, size), hex_rgb(BG))
    scale = (size / 108) * (1 - padding)
    draw_camera(image, scale, hex_rgb(GOLD))
    image.save(PUBLIC / filename, "PNG")


def favicon() -> None:
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="{BG}"/>
  <g fill="none" stroke="{GOLD}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">
    <rect x="16" y="24" width="32" height="22" rx="4"/>
    <circle cx="32" cy="35" r="6"/>
    <path d="M26 24v-2.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V24"/>
  </g>
</svg>
'''
    (PUBLIC / "favicon.svg").write_text(svg)


def jpeg(path: Path, gps: bool) -> None:
    image = Image.new("RGB", (80, 60), (48, 62, 54))
    draw = ImageDraw.Draw(image)
    draw.rectangle([8, 8, 72, 52], outline=hex_rgb(GOLD))
    exif = None
    if gps:
        gps_ifd = {
            piexif.GPSIFD.GPSLatitudeRef: b"N",
            piexif.GPSIFD.GPSLatitude: ((10, 1), (30, 1), (0, 1)),
            piexif.GPSIFD.GPSLongitudeRef: b"E",
            piexif.GPSIFD.GPSLongitude: ((20, 1), (15, 1), (0, 1)),
        }
        exif_ifd = {
            piexif.ExifIFD.DateTimeOriginal: b"2024:06:15 08:30:45",
            piexif.ExifIFD.OffsetTimeOriginal: b"-06:00",
        }
        zeroth = {piexif.ImageIFD.DateTime: b"2024:06:15 08:30:45"}
        exif = piexif.dump({"0th": zeroth, "Exif": exif_ifd, "GPS": gps_ifd})
    if exif:
        image.save(path, "JPEG", quality=85, exif=exif)
    else:
        image.save(path, "JPEG", quality=85)


def main() -> None:
    icon(180, 0.08, "apple-touch-icon.png")
    icon(192, 0.08, "pwa-192.png")
    icon(512, 0.08, "pwa-512.png")
    icon(512, 0.28, "pwa-maskable-512.png")
    favicon()
    jpeg(FIXTURE / "with-gps.jpg", True)
    jpeg(FIXTURE / "no-gps.jpg", False)
    print("wrote icons and fixtures", GOLD, BG, DEEP)


if __name__ == "__main__":
    main()

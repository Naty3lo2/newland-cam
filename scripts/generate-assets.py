#!/usr/bin/env python3
"""Write the tiny EXIF photo fixtures used by tests.

Home Screen icons are not drawn here. Run `npm run icons`.
"""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image, ImageDraw
import piexif

ROOT = Path(__file__).resolve().parents[1]
BRAND = (ROOT / "src" / "config" / "brand.ts").read_text()
FIXTURE = ROOT / "src" / "lib" / "fixtures"
FIXTURE.mkdir(parents=True, exist_ok=True)


def field(name: str) -> str:
    match = re.search(rf"\b{name}:\s*'(#[0-9a-fA-F]+)'", BRAND)
    if not match:
        raise SystemExit(f"missing color {name}")
    return match.group(1)


GOLD = field("gold")


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.removeprefix("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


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
    jpeg(FIXTURE / "with-gps.jpg", True)
    jpeg(FIXTURE / "no-gps.jpg", False)
    print("wrote photo fixtures", GOLD)
    print("Home Screen icons: npm run icons")


if __name__ == "__main__":
    main()

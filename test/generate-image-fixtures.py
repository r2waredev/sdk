"""Regenerate nonpersonal fixtures: Python Pillow + heif-enc 1.23.6.
All artwork is generated here; no photographs or personal metadata.
"""
from pathlib import Path
import random
import struct
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent / 'fixtures'
ROOT.mkdir(exist_ok=True)
font = ImageFont.truetype('/usr/share/fonts/noto/NotoSans-Regular.ttf', 76)
rng = random.Random(20261018)

def artwork(size, alpha=False):
    w, h = size
    mode = 'RGBA' if alpha else 'RGB'
    image = Image.frombytes('RGB', size, rng.randbytes(w * h * 3)).convert(mode)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, w, 650), fill='white')
    draw.rectangle((0, 0, 220, 220), fill='red')
    draw.text((260, 35), 'TOP - SYNTHETIC SCAN', font=font, fill='black')
    draw.text((260, 160), 'Invoice 12345 - Total $42.00', font=font, fill='black')
    draw.text((260, 285), 'Readable attachment text', font=font, fill='black')
    if alpha:
        draw.rectangle((0, h - 400, 400, h), fill=(0, 0, 0, 0))
    return image

large = artwork((3600, 2400))
exif = Image.Exif()
exif[274] = 6
large.save(ROOT / 'large-oriented.jpg', quality=99, exif=exif)
artwork((3200, 2000), True).save(ROOT / 'large-alpha.png')
Image.new('RGB', (1, 1), 'red').save(ROOT / 'tiny.jpg', quality=20, optimize=True)
Image.new('RGBA', (1, 1), (0, 0, 0, 0)).save(ROOT / 'tiny.png', optimize=True)
Image.new('RGB', (32, 16), 'blue').save(ROOT / 'unchanged.gif')
Image.new('RGB', (32, 16), 'blue').save(ROOT / 'unchanged.webp')
(ROOT / 'unchanged.pdf').write_bytes(b'%PDF-1.4\n% synthetic fixture\n')

first = Image.new('RGB', (640, 320), 'red')
ImageDraw.Draw(first).rectangle((0, 0, 80, 80), fill='blue')
second = Image.new('RGB', (320, 640), 'green')
first.save(ROOT / 'heic-first.png')
second.save(ROOT / 'heic-primary.png')
subprocess.run(['heif-enc', '-q', '90', '-o', str(ROOT / 'primary-second.heic'), str(ROOT / 'heic-first.png'), str(ROOT / 'heic-primary.png')], check=True)
# Change the standard pitm FullBox item ID to 2. Image 1 deliberately remains
# first in item order; this catches heic-to's public data[0] behavior.
data = bytearray((ROOT / 'primary-second.heic').read_bytes())
def boxes(start, end):
    while start < end:
        length, kind = struct.unpack_from('>I4s', data, start)
        if kind == b'pitm':
            assert data[start + 8] == 0
            struct.pack_into('>H', data, start + 12, 2)
            return True
        if kind == b'meta' and boxes(start + 12, start + length):
            return True
        start += length
    return False
assert boxes(0, len(data))
(ROOT / 'primary-second.heic').write_bytes(data)
subprocess.run(['heif-enc', '-q', '90', '--rotate-cw', '90', '-o', str(ROOT / 'rotated.heif'), str(ROOT / 'heic-first.png')], check=True)
subprocess.run(['heif-enc', '--avif', '-o', str(ROOT / 'unsupported.avif'), str(ROOT / 'heic-first.png')], check=True)
subprocess.run(['heif-enc', '-q', '95', '--no-alpha', '-o', str(ROOT / 'large.heic'), str(ROOT / 'large-alpha.png')], check=True)
(ROOT / 'corrupt.heic').write_bytes(b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00heicmif1garbage')
print('Generated synthetic image fixtures in', ROOT)

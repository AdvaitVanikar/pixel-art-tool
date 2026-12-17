#!/usr/bin/env python3
"""Contact sheet + crude style stats for judging generated art against references.
usage: sheet.py out.png --ref ref1.png ref2.png --cand a.jpg b.jpg
One row per image: full view | face crop | eye-band crop, with sharpness/saturation/noise numbers."""
import sys, argparse
from PIL import Image, ImageDraw, ImageFilter, ImageStat

ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('--ref', nargs='*', default=[]); ap.add_argument('--cand', nargs='*', default=[])
ap.add_argument('--cell', type=int, default=256)
a = ap.parse_args()

def stats(im):
    g = im.convert('L'); small = g.resize((256, 256))
    lap = small.filter(ImageFilter.Kernel((3, 3), [0, 1, 0, 1, -4, 1, 0, 1, 0], 1, 128))
    sharp = ImageStat.Stat(lap).stddev[0]
    sat = ImageStat.Stat(im.convert('HSV').split()[1]).mean[0]
    flat = small.filter(ImageFilter.GaussianBlur(2))
    from PIL import ImageChops
    noise = ImageStat.Stat(ImageChops.difference(small, flat)).mean[0]
    return sharp, sat, noise

def crop(im, box):
    w, h = im.size
    return im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))

rows = [('REF', p) for p in a.ref] + [('CAND', p) for p in a.cand]
C = a.cell
sheet = Image.new('RGB', (C * 3 + 220, C * len(rows)), (24, 24, 24))
d = ImageDraw.Draw(sheet)
for i, (kind, p) in enumerate(rows):
    im = Image.open(p).convert('RGB')
    s = stats(im)
    for j, box in enumerate([(0, 0, 1, 1), (0.22, 0.12, 0.78, 0.72), (0.25, 0.33, 0.75, 0.52)]):
        c = crop(im, box); c.thumbnail((C, C), Image.LANCZOS)
        sheet.paste(c, (j * C, i * C))
    d.text((C * 3 + 8, i * C + 8), f"{kind}\n{p.split('/')[-1]}\nsharp {s[0]:.1f}\nsat   {s[1]:.0f}\nnoise {s[2]:.2f}", fill=(230, 230, 230))
sheet.save(a.out)
print('saved', a.out)

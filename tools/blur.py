"""Makes the two versions of every game photo: blurred for the question, clear for the reveal.

Put the pictures in private/originals/ and run this, then tools/pack.mjs.
Needs: pip install pillow pillow-heif

private/photos.json is created on the first run, and can be edited:
  {"photos": [{"file": "IMG_1.heic", "blur": [[0.3, 0.1, 0.4, 0.6]], "answer": "", "prompt": "who"}]}
"blur" is "all", "light" (for views with nobody in them), or a list of areas as [left, top, width, height],
each a fraction of the picture. Add "text" as a fifth item to hide a caption.
"crop" is one such area, and cuts both versions down to it.
"answer" can stay empty: the host then picks the name on the setup page.
"""
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps
import pillow_heif

pillow_heif.register_heif_opener()
ROOT = Path('private')
LIST = ROOT / 'photos.json'
KINDS = {'.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'}


def hide(im, areas):
    w, h = im.size
    if areas == 'all':
        return im.filter(ImageFilter.GaussianBlur(max(w, h) * 0.035))
    if areas == 'light':
        return im.filter(ImageFilter.GaussianBlur(max(w, h) * 0.008))
    out = im.copy()
    for x, y, aw, ah, *kind in areas:
        # The blur grows with the area, so a big face is hidden as well as a small one.
        strength = min(aw * w, ah * h) * (0.3 if kind else 0.16)
        mask = Image.new('L', im.size, 0)
        box, draw = [x * w, y * h, (x + aw) * w, (y + ah) * h], ImageDraw.Draw(mask)
        (draw.rectangle if kind else draw.ellipse)(box, fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(strength * (0.1 if kind else 0.25)))
        out.paste(im.filter(ImageFilter.GaussianBlur(strength)), (0, 0), mask)
    return out


def main():
    data = json.loads(LIST.read_text('utf8')) if LIST.exists() else {}
    photos = data.setdefault('photos', [])
    known = {p['file'] for p in photos}
    for f in sorted((ROOT / 'originals').iterdir()):
        if f.suffix.lower() in KINDS and f.name not in known:
            photos.append({'file': f.name, 'blur': 'all', 'answer': '', 'prompt': 'who'})
    for d in ('blurred', 'clear'):
        (ROOT / d).mkdir(exist_ok=True)
    for p in photos:
        raw = (ROOT / 'originals' / p['file']).read_bytes()
        p['id'] = hashlib.sha256(raw).hexdigest()[:16]
        # Turned the right way up; saving without the metadata also drops the GPS position.
        im = ImageOps.exif_transpose(Image.open(ROOT / 'originals' / p['file'])).convert('RGB')
        if 'crop' in p:
            x, y, aw, ah = p['crop']
            im = im.crop([round(x * im.width), round(y * im.height), round((x + aw) * im.width), round((y + ah) * im.height)])
        im.thumbnail((2000, 2000))
        im.save(ROOT / 'clear' / f"{p['id']}.jpg", quality=86)
        hide(im, p.get('blur', 'all')).save(ROOT / 'blurred' / f"{p['id']}.jpg", quality=82)
    LIST.write_text(json.dumps(data, ensure_ascii=False, indent=1), 'utf8')
    print(f'{len(photos)} photos ready')
    show()


def show():
    """Slideshow pictures, from private/slides/: turned the right way up, resized, and stripped of metadata."""
    src, out = ROOT / 'slides', ROOT / 'show'
    if not src.exists():
        return
    out.mkdir(exist_ok=True)
    for f in out.glob('*.jpg'):
        f.unlink()
    for i, f in enumerate(sorted(f for f in src.iterdir() if f.suffix.lower() in KINDS)):
        im = ImageOps.exif_transpose(Image.open(f)).convert('RGB')
        im.thumbnail((2000, 2000))
        im.save(out / f'{i:03d}-{hashlib.sha256(f.read_bytes()).hexdigest()[:16]}.jpg', quality=85)
    print(f'{len(list(out.glob("*.jpg")))} slideshow pictures ready')


main()

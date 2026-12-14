# Turns the Blender renders into the WebP sprites the live channel loads.
#   python3 scripts/blender/finish.py <render_dir>/
# Clouds: the edge of the alpha is feathered a little more, then trimmed to the cloud and scaled to 384 px wide.
# Trees: trimmed so the foot of the trunk is the bottom centre of the picture (the channel stands them there).
import sys, os, json, glob
from PIL import Image, ImageFilter, ImageChops
src = sys.argv[1]; root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
def save(im, path, w):
    if im.width > w: im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path, 'WEBP', quality=84, method=6); print(path, im.size)
for f in sorted(glob.glob(src + 'c[ub]*.png') + glob.glob(src + 'fw*.png')):
    im = Image.open(f).convert('RGBA'); a = im.getchannel('A')
    soft = a.filter(ImageFilter.GaussianBlur(5)); a2 = ImageChops.darker(a, soft.point(lambda v: min(255, int(v * 1.12))))
    im.putalpha(a2); im = im.crop(im.getbbox()); save(im, f'{root}/img/clouds/{os.path.basename(f)[:-4]}.webp', 384)
anc = json.load(open(src + 'anchors.json')) if os.path.exists(src + 'anchors.json') else {}
for n, (ax, ay) in anc.items():
    im = Image.open(src + n + '.png').convert('RGBA'); W, H = im.size; x0, y0, x1, y1 = im.getbbox()
    cx, by = ax * W, ay * H; half = max(cx - x0, x1 - cx) + 1
    im = im.crop((round(cx - half), y0, round(cx + half), round(by) + 1)); save(im, f'{root}/img/trees/{n}.webp', 160)
# Shore cut-away for the swell scene: the base, the part in front of the water, and how its metres map onto the picture.
if os.path.exists(src + 'shore.png'):
    for n in ('shore', 'shore_front'): save(Image.open(src + n + '.png').convert('RGBA'), f'{root}/img/shore/{n}.webp', 1600)
    json.dump(json.load(open(src + 'shore.json')), open(f'{root}/img/shore/shore.json', 'w'))

"""Turn free stock video clips into the 8 demo ads (M4).

The first demo ads were plain coloured slides. This script makes real-looking
15-second ads: real video footage + a brand bar + an end card with the offer,
plus optional background music. The brands are made up (they match the seed
data in the database), so there is no copyright or trademark problem.

1. Download one free clip per ad from pexels.com (no sign-up, free to use) and
   save it in  edge-client/ads_cache/raw/  with the ad's name, e.g.
       ads_cache/raw/toyland.mp4      ads_cache/raw/mega_burger.mp4
   See the search words:   python tools/make_real_ads.py --list
   Optional music: ads_cache/raw/music/<name>.mp3, or one ads_cache/raw/music.mp3 for all.
2. pip install imageio-ffmpeg          (once; it brings its own ffmpeg)
3. python tools/make_real_ads.py       (or --only toyland,mega_burger)

The finished ads replace ads_cache/<name>.mp4 (the old slides are kept once in
ads_cache/old_placeholders/). Everything in ads_cache/ is gitignored.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

EDGE_DIR = Path(__file__).resolve().parents[1]
CACHE = EDGE_DIR / "ads_cache"
RAW = CACHE / "raw"
W, H, FPS = 1280, 720, 30
VIDEO_EXT = (".mp4", ".mov", ".webm", ".mkv", ".m4v")
MUSIC_EXT = (".mp3", ".m4a", ".wav", ".ogg")


@dataclass
class AdDesign:
    name: str  # file name in ads_cache, same as engine/sample_data/ads.json
    brand: str
    offer: str
    tagline: str
    colour: tuple[int, int, int]
    search: str  # words to search on pexels.com


# Same 8 ads (and 15 s length) as the seed data / engine/sample_data/ads.json.
ADS = [
    AdDesign("toyland", "ToyLand", "50% OFF on all toys", "This week only · Centaurus Mall", (255, 120, 30), "kids playing with toys"),
    AdDesign("fruity_juice", "Fruity Juice Box", "Only Rs. 60", "Real fruit. Real fun.", (240, 70, 110), "fruit juice"),
    AdDesign("pixelplay", "PixelPlay Gaming Zone", "First hour FREE", "Level up this weekend", (120, 60, 230), "gaming neon"),
    AdDesign("stride_sneakers", "Stride Sneakers", "New collection · 30% off", "Run your own way", (20, 160, 140), "sneakers running"),
    AdDesign("easy_loans", "Easy Home Loans", "Low monthly instalments", "Your home, sooner than you think", (25, 90, 170), "family new home"),
    AdDesign("fun_park", "Fun Park Family Pass", "4 tickets for Rs. 2,999", "A day the whole family remembers", (250, 180, 0), "amusement park"),
    AdDesign("mega_burger", "Mega Burger Deal", "Burger + fries + drink Rs. 599", "Bring your appetite", (220, 40, 30), "burger fries"),
    AdDesign("volt_energy", "Volt Energy Drink", "Charge your day", "Not for children under 16", (40, 200, 80), "energy drink can"),
]


# ------------------------------------------------------------------ helpers
def ffmpeg_exe() -> str:
    try:
        import imageio_ffmpeg  # pip install imageio-ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        exe = shutil.which("ffmpeg")
        if exe:
            return exe
    sys.exit("ffmpeg not found. Run:  pip install imageio-ffmpeg")


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    names = (["arialbd.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"] if bold
             else ["arial.ttf", "segoeui.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"])
    dirs = [Path("C:/Windows/Fonts"), Path("/usr/share/fonts/truetype/dejavu"),
            Path("/usr/share/fonts/truetype/liberation"), Path("/Library/Fonts")]
    for n in names:
        for d in dirs:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
        try:
            return ImageFont.truetype(n, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def fit(draw: ImageDraw.ImageDraw, text: str, max_w: int, size: int, bold: bool = True):
    """The biggest font (up to size) at which text fits in max_w pixels."""
    while size > 14:
        f = font(size, bold)
        if draw.textlength(text, font=f) <= max_w:
            return f
        size -= 2
    return font(14, bold)


def find(folder: Path, stem: str, exts: tuple[str, ...]) -> Path | None:
    for ext in exts:
        for p in (folder / f"{stem}{ext}", folder / f"{stem}{ext.upper()}"):
            if p.exists():
                return p
    return None


# ------------------------------------------------------------------ overlays (Pillow)
def brand_bar(ad: AdDesign, path: Path) -> None:
    """Bottom strip shown for the whole ad: brand name + offer."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    top = H - 150
    # soft dark gradient so the text reads on any footage
    for y in range(top - 80, H):
        a = int(170 * min(1, (y - (top - 80)) / 120))
        d.line([(0, y), (W, y)], fill=(0, 0, 0, a))
    d.rectangle([0, top, 14, H], fill=(*ad.colour, 255))  # accent stripe
    d.text((48, top + 18), ad.brand, font=fit(d, ad.brand, W - 96, 58), fill="white")
    pill_f = fit(d, ad.offer, W - 140, 34)
    tw = d.textlength(ad.offer, font=pill_f)
    d.rounded_rectangle([46, top + 92, 46 + tw + 36, top + 140], radius=22, fill=(*ad.colour, 255))
    d.text((64, top + 97), ad.offer, font=pill_f, fill="white")
    img.save(path)


def end_card(ad: AdDesign, path: Path) -> None:
    """Last seconds: the brand colour fills the screen with the offer, like a real ad's end."""
    r, g, b = ad.colour
    img = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):  # brand colour, a little darker towards the bottom; footage shows through faintly
        k = 0.6 - 0.25 * y / H
        d.line([(0, y), (W, y)], fill=(int(r * k), int(g * k), int(b * k), 235))

    def centre(text: str, y: int, f, fill="white"):
        d.text(((W - d.textlength(text, font=f)) / 2, y), text, font=f, fill=fill)

    centre(ad.brand, 200, fit(d, ad.brand, W - 160, 96))
    of = fit(d, ad.offer, W - 260, 52)
    ow = d.textlength(ad.offer, font=of)
    d.rounded_rectangle([(W - ow) / 2 - 34, 345, (W + ow) / 2 + 34, 425], radius=40, fill="white")
    centre(ad.offer, 356, of, fill=(r, g, b))
    centre(ad.tagline, 470, fit(d, ad.tagline, W - 200, 36, bold=False), fill=(255, 255, 255, 230))
    img.save(path)


# ------------------------------------------------------------------ video (ffmpeg)
def make_ad(ad: AdDesign, clip: Path, music: Path | None, out: Path, seconds: int, ff: str) -> None:
    card_at = max(1.0, seconds - 3.5)
    with tempfile.TemporaryDirectory() as tmp:
        bar, card = Path(tmp) / "bar.png", Path(tmp) / "card.png"
        brand_bar(ad, bar)
        end_card(ad, card)
        cmd = [ff, "-hide_banner", "-loglevel", "error", "-y",
               "-stream_loop", "-1", "-i", str(clip),           # 0: footage, looped if short
               "-loop", "1", "-i", str(bar),                     # 1: brand bar
               "-loop", "1", "-i", str(card)]                    # 2: end card
        cmd += (["-stream_loop", "-1", "-i", str(music)] if music      # 3: music
                else ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"])
        vf = (
            # fill 1280x720 (crop, never stretch), steady frame rate, a slow push-in like an ad
            f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps={FPS},"
            f"scale=w='{W}*(1+0.06*t/{seconds})':h=-2:eval=frame,crop={W}:{H},setsar=1,"
            f"trim=duration={seconds},setpts=PTS-STARTPTS[v0];"
            f"[1:v]format=rgba,fade=in:st=0.6:d=0.6:alpha=1,fade=out:st={card_at}:d=0.4:alpha=1[b];"
            f"[2:v]format=rgba,fade=in:st={card_at}:d=0.5:alpha=1[c];"
            f"[v0][b]overlay=shortest=1[v1];[v1][c]overlay=shortest=1,"
            f"fade=in:st=0:d=0.4,fade=out:st={seconds - 0.5}:d=0.5,format=yuv420p[v];"
            f"[3:a]atrim=duration={seconds},asetpts=PTS-STARTPTS,"
            f"afade=in:st=0:d=0.5,afade=out:st={seconds - 1.2}:d=1.2[a]"
        )
        cmd += ["-filter_complex", vf, "-map", "[v]", "-map", "[a]", "-t", str(seconds),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-r", str(FPS),
                "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(out)]
        subprocess.run(cmd, check=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="show the file names and pexels.com search links")
    ap.add_argument("--only", help="comma list of ad names, e.g. toyland,mega_burger")
    ap.add_argument("--seconds", type=int, default=15, help="ad length; keep 15 (it must match duration_sec)")
    args = ap.parse_args()

    if args.list:
        print(f"Put one clip per ad in {RAW}{os.sep} with these names:\n")
        for ad in ADS:
            url = "https://www.pexels.com/search/videos/" + ad.search.replace(" ", "%20") + "/?orientation=landscape"
            print(f"  {ad.name}.mp4".ljust(26) + f"{ad.brand:24} {url}")
        print("\nTip: landscape clips, at least 10 s, no real brand logos visible.")
        return 0

    wanted = [a for a in ADS if not args.only or a.name in args.only.split(",")]
    if not wanted:
        print("No ad with that name. Names:", ", ".join(a.name for a in ADS))
        return 1
    RAW.mkdir(parents=True, exist_ok=True)
    ff = ffmpeg_exe()
    made, skipped = 0, []
    for ad in wanted:
        clip = find(RAW, ad.name, VIDEO_EXT)
        if not clip:
            skipped.append(ad.name)
            continue
        music = find(RAW / "music", ad.name, MUSIC_EXT) or find(RAW, "music", MUSIC_EXT)
        out = CACHE / f"{ad.name}.mp4"
        if out.exists():  # keep the first slide version once, in case you want it back
            backup = CACHE / "old_placeholders" / out.name
            if not backup.exists():
                backup.parent.mkdir(exist_ok=True)
                shutil.copy2(out, backup)
        print(f"Making {out.name:22} from {clip.name}" + (f" + {music.name}" if music else " (silent)") + " ...", flush=True)
        tmp_out = out.with_name(f"{ad.name}.making.mp4")
        try:
            make_ad(ad, clip, music, tmp_out, args.seconds, ff)
            os.replace(tmp_out, out)  # the old ad is replaced only when the new one is complete
            made += 1
        except subprocess.CalledProcessError:
            tmp_out.unlink(missing_ok=True)
            print(f"  ffmpeg could not read {clip.name}. Try another clip (MP4 from pexels works).")
    print(f"\nDone: {made} ad(s) made in {CACHE}")
    if skipped:
        print("No clip yet for:", ", ".join(skipped), "(they keep the old video). See: python tools/make_real_ads.py --list")
    return 0


if __name__ == "__main__":
    sys.exit(main())

import json, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
import os; F = os.path.expanduser("~/Library/Fonts/"); W, H, FPS, DUR = 1920, 1080, 30, 30.0
BG, SURF, LINE, INK, MUTED, ACC = "#0D0F14", "#151923", "#2B3140", "#EEF0F5", "#A3A9B8", "#FC97A1"
SHOTS = [(0, "01-card"), (4.5, "02-draft2"), (9, "03-draft1"), (13.5, "04-sending"), (16.5, "05-sent"), (19, "06-takenback"), (22, "07-card2"), (25, "08-privacy")]
BEATS = [(0, "Reply to Telegram from your smart glasses."), (4.5, "Pulling out a phone breaks the moment."),
         (9, "A short answer should take one glance."), (13.5, "Claude drafts it. You tap to send."),
         (19, "Double-tap takes it back for sixty seconds."), (25, "Free and open source. Your Mac, your keys.")]
mono = ImageFont.truetype(F + "GeistMono-Regular.otf", 30); sans = ImageFont.truetype(F + "Geist-Medium.otf", 30)
def lens(name):   # glasses screenshot (transparent bg, green text) -> green on the dark surface, 2x
    im = Image.open(f"raw/{name}.png").convert("RGBA").resize((1152, 576), Image.LANCZOS)
    alpha = im.split()[3]   # the simulator PNG is green text on a transparent background
    green = Image.new("RGB", im.size, "#5FD08A"); base = Image.new("RGB", im.size, SURF)
    return Image.composite(green, base, alpha)
def frame(name):
    f = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(f)
    x0, y0 = (W - 1152) // 2, 120
    d.rounded_rectangle([x0 - 36, y0 - 36, x0 + 1152 + 36, y0 + 576 + 36], 28, fill=SURF, outline=LINE, width=3)
    f.paste(lens(name), (x0, y0))
    d.text((x0 - 36, 40), "GlanceReply", font=sans, fill=INK)
    d.text((x0 - 36 + d.textlength("GlanceReply  ", font=sans), 40), "on Even Realities G2 · simulator, demo mode", font=sans, fill=MUTED)
    d.text((x0 + 1152 + 36 - d.textlength("576 x 288 HUD", font=mono), 44), "576 x 288 HUD", font=mono, fill=ACC)
    return f
frames = {n: frame(n) for _, n in SHOTS}
p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-r", str(FPS), "base.mp4"], stdin=subprocess.PIPE)
XF = 0.3
for i in range(int(DUR * FPS)):
    t = i / FPS; k = max(j for j, (s, _) in enumerate(SHOTS) if s <= t); cur = frames[SHOTS[k][1]]
    if k and t - SHOTS[k][0] < XF: cur = Image.blend(frames[SHOTS[k - 1][1]], cur, (t - SHOTS[k][0]) / XF)
    p.stdin.write(cur.tobytes())
p.stdin.close(); p.wait()
words = []
for i, (s, line) in enumerate(BEATS):
    e = BEATS[i + 1][0] if i + 1 < len(BEATS) else DUR; toks = line.split(); span = (e - s - 0.9); step = span / len(toks)
    for j, w in enumerate(toks): words.append([w, round(s + 0.3 + j * step, 3), round(s + 0.3 + (j + 0.85) * step, 3)])
json.dump({"words": words}, open("words.json", "w")); open("vo.txt", "w").write("\n".join(l for _, l in BEATS) + "\n")
print("ok", len(words))

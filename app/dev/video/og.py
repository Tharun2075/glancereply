import os, sys
from PIL import Image, ImageDraw, ImageFont
F = os.path.expanduser("~/Library/Fonts/")
BG, SURF, LINE, INK, MUTED, ACC, OK = "#0D0F14", "#151923", "#2B3140", "#EEF0F5", "#A3A9B8", "#FC97A1", "#5FD08A"
serif = lambda s: ImageFont.truetype(F + "InstrumentSerif-Regular.ttf", s)
sans = lambda s: ImageFont.truetype(F + "Geist-Medium.otf", s)
mono = ImageFont.truetype(F + "GeistMono-Regular.otf", 24)
im = Image.new("RGB", (1280, 640), BG); d = ImageDraw.Draw(im)
d.text((64, 56), "Even Realities G2 · free · MIT", font=mono, fill=OK)
d.text((60, 92), "GlanceReply", font=serif(104), fill=INK)
y = 228
for line in ["Reply to Telegram", "from your smart glasses"]:
    d.text((64, y), line, font=sans(40), fill=INK); y += 52
y += 22
for line in ["Claude writes the drafts, you tap to send.", "whisper.cpp dictation on your Mac.", "60 s to take it back."]:
    d.text((64, y), line, font=sans(26), fill=MUTED); y += 38
d.text((64, 560), "github.com/Tharun2075/glancereply", font=mono, fill=ACC)
s = Image.open("raw/01-card.png").convert("RGBA").resize((576, 288), Image.LANCZOS)
lensimg = Image.composite(Image.new("RGB", s.size, OK), Image.new("RGB", s.size, SURF), s.split()[3])
x0, y0 = 1280 - 64 - 576 - 24, (640 - 288) // 2
d.rounded_rectangle([x0 - 24, y0 - 24, x0 + 576 + 24, y0 + 288 + 24], 24, fill=SURF, outline=LINE, width=3)
im.paste(lensimg, (x0, y0))
d.text((x0 - 24, y0 + 288 + 40), "the G2 HUD, 576 x 288", font=mono, fill=MUTED)
im.save(sys.argv[1], optimize=True)

from PIL import Image, ImageDraw, ImageFont

FONT = r"C:\Windows\Fonts\msyh.ttc"
BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
BG = (16, 18, 22)
FG = (232, 236, 244)
SUB = (150, 158, 172)
ACCENT = (255, 92, 92)
OK = (74, 222, 128)

def compose(before, after, width, out, left_note, right_note):
    ib = Image.open(before).convert("RGB")
    ia = Image.open(after).convert("RGB")
    pad, gap, top = 28, 28, 132
    W = pad * 2 + width * 2 + gap
    H = top + max(ib.height, ia.height) + 64
    canvas = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(canvas)
    f_title = ImageFont.truetype(BOLD, 26)
    f_tag = ImageFont.truetype(BOLD, 22)
    f_note = ImageFont.truetype(FONT, 18)

    d.text((pad, 24), "移动端侧栏：优化前 / 优化后", font=f_title, fill=FG)
    d.text((W - pad - 210, 30), "390×844" if width == 390 else "480×844", font=f_note, fill=SUB)

    canvas.paste(ib, (pad, top))
    canvas.paste(ia, (pad + width + gap, top))

    # 标签条
    d.rectangle([pad, top - 34, pad + 92, top - 4], fill=(70, 30, 30))
    d.text((pad + 14, top - 32), "优化前", font=f_tag, fill=ACCENT)
    d.rectangle([pad + width + gap, top - 34, pad + width + gap + 92, top - 4], fill=(25, 55, 38))
    d.text((pad + width + gap + 14, top - 32), "优化后", font=f_tag, fill=OK)

    d.text((pad, top + ib.height + 14), left_note, font=f_note, fill=SUB)
    d.text((pad + width + gap, top + ia.height + 14), right_note, font=f_note, fill=SUB)
    canvas.save(out)
    print(out, canvas.size)

compose("before-390.png", "after-390.png", 390, "对比-390.png",
        "280px 侧栏挤占主区，主区仅剩 110px", "334px 抽屉覆盖，主区留 56px + 32% 遮罩")
compose("before-480.png", "after-480.png", 480, "对比-480.png",
        "280px 侧栏挤占主区，主区剩 200px", "280px 抽屉覆盖，同样留 200px + 32% 遮罩")

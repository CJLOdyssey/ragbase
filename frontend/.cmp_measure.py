from PIL import Image
import os

A = r"C:\Users\odyssey\AppData\Local\Doubao\User Data\ClipboardTemp\9c2cea7e-7931-4106-98f8-7c22c2a2181b.png"
B = r"C:\Users\odyssey\AppData\Local\Doubao\User Data\ClipboardTemp\aa3526c8-286e-438a-bbed-cbf82b9b274e.png"

for name, path in [("A(优化后)", A), ("B(项目现状)", B)]:
    im = Image.open(path).convert("RGB")
    w, h = im.size
    px = im.load()
    # 背景色取左上角
    bg = px[2, h // 2]
    # 找行背景（比背景亮）
    def lum(c):
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    rows = []
    for y in range(h):
        cnt = sum(1 for x in range(w) if lum(px[x, y]) - lum(bg) > 4)
        rows.append(cnt)
    ys = [y for y, c in enumerate(rows) if c > w * 0.5]
    print(name, "size", (w, h), "bg", bg)
    if ys:
        top, bot = ys[0], ys[-1]
        print("  row band y", top, bot, "h", bot - top + 1)
        ymid = (top + bot) // 2
        rowbg = px[w - 6, ymid]
        print("  rowbg", rowbg)
        # 行的水平范围
        xs = [x for x in range(w) if lum(px[x, ymid]) - lum(bg) > 4]
        print("  row x", xs[0], xs[-1])
    os.makedirs("cmp", exist_ok=True)
    im.resize((w * 3, h * 3), Image.LANCZOS).save(f"cmp/{os.path.basename(path)[:6]}-3x.png")

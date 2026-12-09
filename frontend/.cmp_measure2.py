from PIL import Image

A = r"C:\Users\odyssey\AppData\Local\Doubao\User Data\ClipboardTemp\9c2cea7e-7931-4106-98f8-7c22c2a2181b.png"
B = r"C:\Users\odyssey\AppData\Local\Doubao\User Data\ClipboardTemp\aa3526c8-286e-438a-bbed-cbf82b9b274e.png"

def lum(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def analyze(path, label, row_y0, row_y1, row_x0, row_x1):
    im = Image.open(path).convert("RGB")
    px = im.load()
    w, h = im.size
    ymid = (row_y0 + row_y1) // 2
    print(f"== {label} {w}x{h}")
    print("  pill bg(center)", px[row_x0 + 6, ymid], " bg(outside)", px[2, h - 3])
    # 文字行：在行内按亮度阈值找文本像素的纵向范围
    def text_rows(x0, x1):
        ys = []
        for y in range(row_y0, row_y1 + 1):
            c = sum(1 for x in range(x0, x1) if lum(px[x, y]) > 120)
            if c > 1:
                ys.append(y)
        return (ys[0], ys[-1], ys[-1] - ys[0] + 1) if ys else None
    # 找标题区（去掉左图标 26px 与右 60px）
    print("  title band", text_rows(row_x0 + 26, row_x1 - 70))
    # 右侧点点区域：取最后 40px
    xs, ys = [], []
    for y in range(row_y0, row_y1 + 1):
        for x in range(row_x1 - 40, row_x1 + 1):
            if lum(px[x, y]) > 90:
                xs.append(x); ys.append(y)
    if xs:
        print("  dots bbox", (min(xs), min(ys), max(xs), max(ys)), "w", max(xs) - min(xs) + 1, "h", max(ys) - min(ys) + 1, "right gap", row_x1 - max(xs))
    # 左侧图标
    xs2, ys2 = [], []
    for y in range(row_y0, row_y1 + 1):
        for x in range(row_x0, row_x0 + 30):
            if lum(px[x, y]) > 90:
                xs2.append(x); ys2.append(y)
    if xs2:
        print("  icon bbox", (min(xs2), min(ys2), max(xs2), max(ys2)), "w", max(xs2) - min(xs2) + 1, "h", max(ys2) - min(ys2) + 1, "left gap", min(xs2) - row_x0)

analyze(A, "A 优化后", 30, 69, 13, 240)
analyze(B, "B 项目现状", 37, 94, 0, 263)

"""拼接截图：python -I dev/sheet.py 输出.png x0 x1 输入1 输入2 ..."""
import sys
from PIL import Image
out, x0, x1 = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
ims = [Image.open(p).convert('RGB') for p in sys.argv[4:]]
ims = [i.crop((x0, 0, x1, i.height)) for i in ims]
sheet = Image.new('RGB', (sum(i.width for i in ims), ims[0].height))
x = 0
for i in ims:
    sheet.paste(i, (x, 0)); x += i.width
sheet.save(out)

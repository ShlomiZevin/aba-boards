# python measure.py <video folder> <a> <b>   where art/<b>.png differs from art/<a>.png (master vs talk = eyes + mouths):
# prints boxes (centre x,y and half width,height, ready for PEOPLE / FACES) and writes tmp/measure.jpg with them drawn.
import sys, os, cv2, numpy as np
d, a, b = sys.argv[1:4]; d = d if os.path.isdir(d) else 'C:/workspace/aba/game-assets/videos/' + d
A, B = [cv2.imread(f'{d}/art/{x}.png') for x in (a, b)]
m = cv2.morphologyEx((np.abs(A.astype(int) - B).sum(2) > 90).astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
n, _, s, _ = cv2.connectedComponentsWithStats(cv2.dilate(m, np.ones((9, 9), np.uint8))); out = B.copy()
for x, y, w, h, area in s[1:]:
    if area < 500 or w > 200 or min(w, h) < 14: continue
    print((int(x + w // 2), int(y + h // 2), int(w // 2 + 3), int(h // 2 + 4))); cv2.rectangle(out, (x, y), (x + w, y + h), (0, 0, 255), 2); cv2.putText(out, f'{x + w // 2},{y + h // 2}', (x, y - 4), 0, .5, (0, 0, 255), 1)
os.makedirs(d + '/tmp', exist_ok=True); cv2.imwrite(d + '/tmp/measure.jpg', out)

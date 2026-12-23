# Membuat semua aset logo. Jalankan dari akar proyek: python3 brand/build.py
import math
from playwright.sync_api import sync_playwright
NAVY, BLUE, CYAN, W = '#0b1b3f', '#2456ff', '#0fbfe0', '#ffffff'
def arc(turn):  # setengah cincin yang berpindah radius, sehingga kedua ujung saling mengunci
    pts = []
    for i in range(61):
        a = 64 + i * 232 / 60
        r = 22 - 5 * math.sin(math.radians(a)); t = math.radians(a + turn)
        pts.append(f'{32 + r*math.cos(t):.2f} {32 - r*math.sin(t):.2f}')
    return 'M' + 'L'.join(pts)
A, B = arc(0), arc(180)
def mark(a, b): return f'<g fill="none" stroke-width="7.6" stroke-linecap="round" stroke-linejoin="round"><path stroke="{a}" d="{A}"/><path stroke="{b}" d="{B}"/></g>'
def word(c):
    L = [('M0 20V0L14 20V0',0), ('M10 0a10 10 0 1 0 .01 0',22), ('M0 0V20H11',50), ('M0 20V0H7a6 6 0 0 1 0 12H0',74), ('M0 20L8 0L16 20M3.5 13H12.5',94), ('M0 0L7 10L14 0M7 10V20',116)]
    return f'<g fill="none" stroke="{c}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">' + ''.join(f'<path transform="translate({x} 0)" d="{d}"/>' for d,x in L) + '</g>'
def svg(vb, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="NOL PAY">{body}</svg>'
logo = lambda a,b,t: svg('0 0 214 64', mark(a,b) + f'<g transform="translate(78 22)">{word(t)}</g>')
icon = svg('0 0 64 64', f'<rect width="64" height="64" rx="14" fill="{NAVY}"/><g transform="translate(6.4 6.4) scale(.8)">{mark(W,CYAN)}</g>')
files = {'logo': logo(NAVY,BLUE,NAVY), 'logo-dark': logo(W,CYAN,W), 'logo-mono': logo(NAVY,NAVY,NAVY), 'mark': svg('0 0 64 64', mark(NAVY,BLUE)), 'icon': icon}
for n, s in files.items(): open(f'brand/{n}.svg','w').write(s)
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page()
    for name, src, w, h in [('logo','logo',1070,320), ('logo-dark','logo-dark',1070,320), ('logo-mono','logo-mono',1070,320), ('icon-512','icon',512,512), ('icon-192','icon',192,192), ('apple-touch-icon','icon',180,180), ('favicon-32','icon',32,32)]:
        pg.set_viewport_size({'width': w, 'height': h})
        pg.set_content('<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>' + files[src])
        pg.screenshot(path=f'brand/{name}.png', omit_background=True)
    br.close()

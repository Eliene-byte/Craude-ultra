"""Alfabeto geométrico monolinear — CRAUDE ULTRA."""
import math
import pathlib

W = 21.0          # espessura do traço
H = 100.0         # altura das capitulares
S = W / 2         # meia espessura

def n(v):
    s = f'{v:.2f}'
    return s.rstrip('0').rstrip('.')

def pt(cx, cy, r, deg):
    a = math.radians(deg)
    return cx + r * math.cos(a), cy + r * math.sin(a)

# ---- letras: (definição do path, largura da letra) ----
def C():
    r = 41.0
    cx, cy = 50.0, 50.0
    x1, y1 = pt(cx, cy, r, -38)
    x2, y2 = pt(cx, cy, r, 38)
    d = f'M{n(x1)} {n(y1)}A{n(r)} {n(r)} 0 1 0 {n(x2)} {n(y2)}'
    return d, 2 * r + 2 * S

def R():
    r = 26.0
    d = (
        f'M{n(S)} 0L{n(S)} 100'
        f'M{n(S)} {n(S)}L40 {n(S)}'
        f'A{n(r)} {n(r)} 0 0 1 40 {n(S + 2 * r)}'
        f'L{n(S)} {n(S + 2 * r)}'
        f'M44 {n(S + 2 * r)}L79 100'
    )
    return d, 79 + S

def A():
    d = (
        f'M{n(S)} 100L40 {n(S)}L52 {n(S)}L79 100'
        f'M24 64L67 64'
    )
    return d, 79 + S

def U():
    r = 41.0
    d = (
        f'M{n(S)} 0L{n(S)} {n(55)}'
        f'A{n(r)} {n(r)} 0 0 0 {n(S + 2 * r)} {n(55)}'
        f'L{n(S + 2 * r)} 0'
    )
    return d, 2 * r + 2 * S

def D():
    r = 41.0
    d = (
        f'M{n(S)} 0L{n(S)} 100'
        f'M{n(S)} {n(S)}L40 {n(S)}'
        f'A{n(r)} {n(r)} 0 0 1 40 {n(100 - S)}'
        f'L{n(S)} {n(100 - S)}'
    )
    return d, 40 + r + S

def E():
    d = (
        f'M{n(S)} 0L{n(S)} 100'
        f'M{n(S)} {n(S)}L78 {n(S)}'
        f'M{n(S)} 50L65 50'
        f'M{n(S)} {n(100 - S)}L78 {n(100 - S)}'
    )
    return d, 78 + S

def L():
    d = f'M{n(S)} 0L{n(S)} {n(100 - S)}L74 {n(100 - S)}'
    return d, 74 + S

def T():
    d = f'M0 {n(S)}L88 {n(S)}M44 {n(S)}L44 100'
    return d, 88

def F():
    d = (
        f'M{n(S)} 0L{n(S)} 100'
        f'M{n(S)} {n(S)}L74 {n(S)}'
        f'M{n(S)} 52L60 52'
    )
    return d, 74 + S

def M():
    rw = 87.0
    d = (
        f'M{n(S)} 100L{n(S)} 0'
        f'M{n(rw)} 100L{n(rw)} 0'
        f'M{n(S)} 0L{n((rw + S) / 2)} 64L{n(rw)} 0'
    )
    return d, rw + S

LETTERS = dict(C=C, R=R, A=A, U=U, D=D, E=E, L=L, T=T, F=F, M=M)
GAP = 24.0

def layout(text, x0=0.0):
    items, x = [], x0
    for i, ch in enumerate(text):
        d, w = LETTERS[ch]()
        items.append((d, x))
        x += w + (GAP if i < len(text) - 1 else 0)
    return items, x - x0

def build(slash_color=None, slash_w=None, pad=10.0, suffix=None):
    left, w1 = layout('CRAUDE', 0)
    x = w1 + 42
    slash = f'M{n(x)} 100L{n(x + 27)} 0'
    x2 = x + 27 + 42
    right, w2 = layout('ULTRA', x2)
    items = left + right
    total = x2 + w2
    if suffix:
        x3 = total + 72
        extra, w3 = layout(suffix, x3)
        items = items + extra
        total = x3 + w3
    body = []
    for d, xo in items:
        body.append(f'    <path transform="translate({n(xo)} 0)" d="{d}"/>')
    extra = ''
    if slash_color:
        extra = f' stroke="{slash_color}" stroke-width="{n(slash_w or W)}"'
    body.append(f'    <path d="{slash}"{extra}/>')
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{n(total + 2 * pad)}" height="{n(100 + 2 * pad)}" '
        f'viewBox="{n(-pad)} {n(-pad)} {n(total + 2 * pad)} {n(100 + 2 * pad)}" '
        f'fill="none" stroke="currentColor" stroke-width="{n(W)}" stroke-linecap="butt" '
        'stroke-linejoin="miter" stroke-miterlimit="4">'
    )
    return head + '\n' + '\n'.join(body) + '\n</svg>\n', total

INK = '#F2F0E9'
INK_BLACK = '#141413'
CLAY = '#D97757'

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / 'public' / 'assets'

def write(name, letter_color, slash_color, suffix=None):
    svg, total = build(slash_color=slash_color, suffix=suffix)
    svg = svg.replace('stroke="currentColor"', f'stroke="{letter_color}"', 1)
    (OUT / name).write_text(svg)
    return total

total = write('craude-ultra.svg', INK, CLAY)
write('craude-ultra-black.svg', INK_BLACK, CLAY)
write('craude-ultra-mono.svg', INK, INK)
write('craude-ultra-farm.svg', INK, CLAY, suffix='FARM')
write('craude-ultra-farm-black.svg', INK_BLACK, CLAY, suffix='FARM')
print('ok · largura', n(total))

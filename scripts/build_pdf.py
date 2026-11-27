"""Build a print-ready HTML from the markdown docs, then print it to PDF with the browser.

Usage: python scripts/build_pdf.py
Writes docs/_print.html (both documents, cover + contents + running heads).
"""
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / 'docs'

COVER = {
    'TECHNICAL_REPORT.md': dict(
        kicker='AOTN · EnviroSense-Dust · Phase 2',
        title='EnviroSense-Dust',
        subtitle='Digital twin of a dust-monitored production atelier',
        meta=[('Document', 'Technical report'), ('Live build', 'envirosense-dust-twin.vercel.app'),
              ('Source', 'github.com/mejriahmednourallah/envirosense-dust-twin')],
    ),
    'DEMO_SCRIPT.md': dict(
        kicker='AOTN · EnviroSense-Dust · Phase 2',
        title='Demo script',
        subtitle='Four scenarios, ninety seconds each',
        meta=[('Document', 'Presentation script'), ('Audience', 'jury / supervisor')],
    ),
}

CSS = """
@page { size: A4; margin: 20mm 18mm 22mm; }
@page :first { margin: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 10.5pt/1.55 "DejaVu Serif", Georgia, serif; color: #12181f; margin: 0; }
.cover { page-break-after: always; height: 297mm; box-sizing: border-box; padding: 34mm 24mm 22mm;
  background: linear-gradient(160deg, #0b1622 0%, #10243a 55%, #123048 100%); color: #eaf1f8; }
.cover .kicker { font: 600 9pt/1.4 "DejaVu Sans", system-ui, sans-serif; letter-spacing: .22em;
  text-transform: uppercase; color: #6fa8d6; }
.cover h1 { font: 700 40pt/1.05 "DejaVu Sans", system-ui, sans-serif; margin: 12mm 0 4mm; letter-spacing: -.02em; }
.cover .sub { font: 400 15pt/1.4 "DejaVu Sans", system-ui, sans-serif; color: #b9cee0; max-width: 130mm; }
.cover .rule { width: 46mm; height: 3px; background: #3f8fd0; margin: 10mm 0; }
.cover dl { display: grid; grid-template-columns: 32mm 1fr; gap: 2mm 4mm;
  font: 9.5pt/1.4 "DejaVu Sans", system-ui, sans-serif; color: #cfe0ee; margin-top: 46mm; }
.cover dt { color: #7fa6c4; text-transform: uppercase; font-size: 8pt; letter-spacing: .12em; }
.cover dd { margin: 0; }
.toc { page-break-after: always; }
.toc h2 { font: 700 18pt/1.2 "DejaVu Sans", system-ui, sans-serif; color: #10243a; margin: 0 0 6mm; }
.toc ol { list-style: none; padding: 0; margin: 0; font: 10.5pt/1.9 "DejaVu Sans", system-ui, sans-serif; }
.toc ol li { border-bottom: 1px dotted #c8d3de; }
.toc ol li a { color: #14202c; text-decoration: none; }
.toc .lvl2 { padding-left: 7mm; font-size: 9.5pt; color: #4a5b6c; }
h1.doc { font: 700 24pt/1.15 "DejaVu Sans", system-ui, sans-serif; color: #10243a;
  border-bottom: 3px solid #3f8fd0; padding-bottom: 3mm; margin: 0 0 6mm; page-break-before: always; }
h2 { font: 700 14pt/1.25 "DejaVu Sans", system-ui, sans-serif; color: #123048; margin: 9mm 0 3mm;
  page-break-after: avoid; }
h3 { font: 700 11.5pt/1.3 "DejaVu Sans", system-ui, sans-serif; color: #1b3a52; margin: 6mm 0 2mm;
  page-break-after: avoid; }
p { margin: 0 0 3mm; text-align: justify; hyphens: auto; }
strong { color: #0d2233; }
a { color: #1f6fb2; text-decoration: none; }
ul, ol { margin: 0 0 3.5mm; padding-left: 6mm; }
li { margin-bottom: 1.2mm; }
code { font: 9pt/1.4 "DejaVu Sans Mono", monospace; background: #eef3f8; padding: .4mm 1.2mm;
  border-radius: 2px; color: #123048; }
pre { background: #0f1a24; color: #d7e3ee; padding: 4mm; border-radius: 3px; font-size: 8pt;
  line-height: 1.45; overflow: hidden; page-break-inside: avoid; }
pre code { background: none; color: inherit; padding: 0; }
table { width: 100%; border-collapse: collapse; margin: 3mm 0 5mm; font-size: 9pt;
  page-break-inside: avoid; }
th { background: #123048; color: #eaf1f8; text-align: left; padding: 2mm 2.5mm;
  font: 600 8.6pt/1.3 "DejaVu Sans", system-ui, sans-serif; }
td { padding: 1.8mm 2.5mm; border-bottom: 1px solid #dde5ee; vertical-align: top; }
tr:nth-child(even) td { background: #f6f9fc; }
blockquote { margin: 3mm 0; padding: 3mm 5mm; border-left: 3px solid #3f8fd0; background: #f2f7fc;
  font-style: italic; color: #2a3b4d; page-break-inside: avoid; }
blockquote p:last-child { margin: 0; }
hr { border: none; border-top: 1px solid #d7dfe8; margin: 6mm 0; }
"""


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')


def build(md_path):
    src = md_path.read_text()
    body = markdown.markdown(src, extensions=['tables', 'fenced_code', 'toc', 'attr_list'])
    # first H1 becomes the document title page heading, sections get ids for the contents list
    body = re.sub(r'<h1>(.*?)</h1>', lambda m: f'<h1 class="doc" id="{slug(re.sub("<.*?>", "", m.group(1)))}">{m.group(1)}</h1>', body, count=1)
    body = re.sub(r'<h2>(.*?)</h2>', lambda m: f'<h2 id="{slug(re.sub("<.*?>", "", m.group(1)))}">{m.group(1)}</h2>', body)
    heads = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body)
    toc = ''.join(f'<li><a href="#{i}">{t}</a></li>' for i, t in heads)
    return body, toc


def cover_html(c):
    meta = ''.join(f'<dt>{k}</dt><dd>{v}</dd>' for k, v in c['meta'])
    return (f'<section class="cover"><div class="kicker">{c["kicker"]}</div>'
            f'<h1>{c["title"]}</h1><div class="rule"></div>'
            f'<div class="sub">{c["subtitle"]}</div><dl>{meta}</dl></section>')


def main(docs=('TECHNICAL_REPORT.md', 'DEMO_SCRIPT.md'), out_name='_print.html'):
    parts, toc_all = [], ''
    for name in docs:
        body, toc = build(DOCS / name)
        parts.append(cover_html(COVER[name]) + '<section class="toc"><h2>Contents</h2><ol>' + toc + '</ol></section>' + body)
        toc_all += toc
    html = (f'<!doctype html><html lang="en"><head><meta charset="utf-8">'
            f'<title>EnviroSense-Dust — report</title><style>{CSS}</style></head><body>'
            + ''.join(parts) + '</body></html>')
    out = DOCS / out_name
    out.write_text(html)
    print(out, len(html), 'chars')


if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1 and sys.argv[1] == 'script':
        main(('DEMO_SCRIPT.md',), '_script.html')
    else:
        main()

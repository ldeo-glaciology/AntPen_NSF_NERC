"""Write the story's words to an editable script: script/SHIVER_script.docx (for Track Changes) and
script/SCRIPT.md, one section per beat with a still of what is on screen.

    node scripts/render_video.mjs --version full --stills T1,T2,... --out STILLS_DIR   # one still per beat
    python scripts/write_script.py STILLS_DIR

The words come from js/beats.js and the title card and end card from index.html, so the script always
matches the page. Edits come back through the .docx; apply them to beats.js, not to this script's output.
"""
import sys, json, re, html, subprocess, datetime as dt
from pathlib import Path
from PIL import Image
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.table import WD_TABLE_ALIGNMENT

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "script"
STILLS = Path(sys.argv[1])
(OUT / "stills").mkdir(parents=True, exist_ok=True)

story = json.loads(subprocess.check_output(
    ["node", "-e", 'import("./js/beats.js").then(m => console.log(JSON.stringify({title: m.TITLE, subtitle: m.SUBTITLE, dek: m.DEK, beats: m.VERSIONS.full})))'],
    cwd=ROOT, text=True))
page = (ROOT / "index.html").read_text()

# What the reader sees during each beat, for an editor who has not opened the page
SEEN = {
    "intro": "Greenland and Antarctica side by side, coloured by ice speed, with moving lines that follow the direction of flow. The view settles on Antarctica.",
    "why": "The camera moves in towards the Amundsen Sea coast of West Antarctica.",
    "measure": "Zoom into a 5 km patch of the Pine Island ice shelf. Two Sentinel-2 images flick back and forth; yellow boxes track features and arrows show how far they moved. A readout gives the distance and speed.",
    "fragments": "A timeline of every measurement epoch, one row per dataset, Antarctica above Greenland. A yellow line sweeps from 1960 to 2026 while counters climb to 8,127 velocity fields and 43 datasets.",
    "problem": "Six tiles of the same 128 km square of Pine Island Glacier, each from a different dataset, labelled with dataset, years and pixel size.",
    "unify": "The tiles slide together, then 44 epochs stack into a tilted data cube with a time axis from 1995 to 2024.",
    "chunks": "The cube shows a tall yellow tower, then a blue block, then a pink slab. Bars beneath compare reads and megabytes needed for one Pine Island time series.",
    "series": "A Pine Island speed chart fills from 1992 to 2024, dots coloured by dataset family. Above it, a map of the glacier steps through the years as the ice front retreats.",
    "seasonal": "A chart for Saqqarliup Sermia, Greenland: first annual averages only (flat), then 12-day and 24-day data appear and the chart zooms to 2014 onwards, showing yearly pulses.",
    "change": "Antarctica coloured by speed change from 1995–2001 to 2020–22 (warm faster, blue slower), labelled Amundsen Sea, Getz, George VI, Larsen B and Totten. Then zooms to Pine Island and to the Larsen B embayment.",
    "agree": "The Pine Island chart again, zoomed to 2014–2025, so the different datasets can be compared point by point.",
    "beyond": "Both ice sheets with flow lines again, with Brunt Ice Shelf and West Greenland labelled.",
    "tool": "A screenshot of the SHIVER app with a Pine Island time series, with three response times beneath it.",
    "credit": "The names of all 43 contributing datasets appear in columns over a dimmed map. The video ends on a SHIVER card with links.",
}
TITLES = {
    "intro": "Ice in motion", "why": "Why speed matters", "measure": "Measuring speed from space", "fragments": "Six decades of measurements",
    "problem": "The fragmentation problem", "unify": "One grid, one cube", "chunks": "Chunks in the cloud", "series": "Pine Island in one click",
    "seasonal": "What one timescale misses", "change": "Antarctica's change in one map", "agree": "Do the datasets agree?",
    "beyond": "Other questions", "tool": "The SHIVER app", "credit": "Credit where it is due",
}


def runs(fragment):
    """HTML fragment -> list of paragraphs, each a list of (text, bold). Links keep their text only."""
    paras = []
    for p in re.findall(r"<p[^>]*>(.*?)</p>", fragment, re.S):
        out, bold = [], False
        for tok in re.split(r"(<[^>]+>)", p):
            if not tok:
                continue
            if tok.startswith("<"):
                if re.match(r"<strong\b", tok): bold = True
                elif tok.startswith("</strong"): bold = False
                continue
            out.append((html.unescape(re.sub(r"\s+", " ", tok)), bold))
        if out:
            out[0] = (out[0][0].lstrip(), out[0][1])
            out[-1] = (out[-1][0].rstrip(), out[-1][1])
            paras.append(out)
    return paras


def plain(paras):
    return "\n\n".join("".join(f"**{t}**" if b else t for t, b in p) for p in paras)


def endcard():
    block = re.search(r'<div id="endcard">(.*?)</div>', page, re.S).group(1)
    return [html.unescape(re.sub(r"<[^>]+>", "", l)).strip() for l in re.findall(r"<(?:h1|p)[^>]*>.*?</(?:h1|p)>", block, re.S)]


byline = html.unescape(re.sub(r"<[^>]+>", "", re.search(r'<p class="byline">(.*?)</p>', page, re.S).group(1)))
byline = re.sub(r"\s+", " ", byline).strip()
shots = sorted(STILLS.glob("frame_*.png"), key=lambda p: float(p.stem.split("_")[1]))
assert len(shots) == len(story["beats"]), (len(shots), len(story["beats"]))

# ------------------------------------------------------------------ Word
doc = Document()
st = doc.styles["Normal"]
st.font.name = "Calibri"
st.font.size = Pt(11)
for s in doc.sections:
    s.left_margin = s.right_margin = Cm(2)
    s.top_margin = s.bottom_margin = Cm(1.8)

doc.add_heading("SHIVER explainer: script for editing", 0)
doc.add_paragraph(f"Generated {dt.date.today():%d %B %Y} from the current version of the page and video.")
doc.add_heading("How to edit", 2)
for line in [
    "Turn on Track Changes (Review > Track Changes) before editing, and use comments for questions.",
    "Edit the shaded text only: the video caption and the page text of each section. The grey notes describe the picture and are not shown to readers.",
    "Each video caption is on screen for the number of seconds shown, so keep it about as short as it is now. Sections marked 'page only' are not in the video.",
    "Citations are written as author and year; their links are kept when the edits are applied. If you add a citation, give the DOI in a comment.",
    "Numbers come from the SHIVER data or the paper. If you change one, add a comment saying where the new value comes from.",
]:
    doc.add_paragraph(line, style="List Bullet")

GREY = RGBColor(0x66, 0x6E, 0x78)


def label(cell, text):
    p = cell.add_paragraph()
    r = p.add_run(text)
    r.bold = True
    r.font.size = Pt(9)
    r.font.color.rgb = GREY
    return p


def shade(paragraph):
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement
    pPr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), "EEF3F8")
    pPr.append(shd)


doc.add_heading("Title card (top of the page)", 1)
for name, value in [("Title", story["title"]), ("Subtitle", story["subtitle"]), ("Introduction", story["dek"]), ("Byline", byline)]:
    p = doc.add_paragraph()
    r = p.add_run(f"{name}: ")
    r.bold = True
    r.font.color.rgb = GREY
    q = doc.add_paragraph(value)
    shade(q)

md = [f"# SHIVER explainer: script for editing\n\nGenerated {dt.date.today():%d %B %Y} from `js/beats.js` and `index.html`. Edit the Word version with Track Changes; this copy is for reading.\n",
      "## Title card\n", f"**Title:** {story['title']}\n", f"**Subtitle:** {story['subtitle']}\n", f"**Introduction:** {story['dek']}\n", f"**Byline:** {byline}\n"]

for n, (b, shot) in enumerate(zip(story["beats"], shots), 1):
    jpg = OUT / "stills" / f"{n:02d}_{b['id']}.jpg"
    im = Image.open(shot).convert("RGB")
    im.thumbnail((540, 960))
    im.save(jpg, "JPEG", quality=82)

    doc.add_page_break() if n % 2 == 1 else None
    doc.add_heading(f"{n}. {TITLES[b['id']]}", 1)
    sub = doc.add_paragraph()
    r = sub.add_run(f"Section id: {b['id']}  ·  full video {b['dur']} s  ·  " + (f"short video {b['short']} s" if b.get("short") else "page only, not in the short video"))
    r.font.size = Pt(9)
    r.font.color.rgb = GREY

    t = doc.add_table(rows=1, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    left, right = t.rows[0].cells
    left.width, right.width = Cm(4.6), Cm(12.4)
    left.paragraphs[0].add_run().add_picture(str(jpg), width=Cm(4.4))
    cap = left.add_paragraph(f"Still from the current version ({shot.stem.split('_')[1].lstrip('0') or '0'} s into the full video).")
    cap.runs[0].font.size = Pt(8)
    cap.runs[0].font.color.rgb = GREY

    right.paragraphs[0].text = ""
    label(right, "On screen (not shown to readers)")
    seen = right.add_paragraph(SEEN[b["id"]])
    seen.runs[0].font.size = Pt(9.5)
    seen.runs[0].font.color.rgb = GREY
    label(right, "Video caption")
    c = right.add_paragraph(b["caption"])
    shade(c)
    label(right, "Page text")
    paras = runs(b["html"])
    for para in paras:
        q = right.add_paragraph()
        for text, bold in para:
            q.add_run(text).bold = bold
        shade(q)

    md += [f"\n## {n}. {TITLES[b['id']]}\n",
           f"`{b['id']}` · full video {b['dur']} s · " + (f"short video {b['short']} s" if b.get("short") else "page only") + "\n",
           f"![{b['id']}](stills/{jpg.name})\n",
           f"*On screen:* {SEEN[b['id']]}\n",
           f"**Video caption:** {b['caption']}\n",
           "**Page text:**\n", plain(paras) + "\n"]

doc.add_page_break()
doc.add_heading("End card (last seconds of the video)", 1)
for line in endcard():
    shade(doc.add_paragraph(line))
md += ["\n## End card\n"] + [f"{l}\n" for l in endcard()]
note = doc.add_paragraph("The Sources and method section at the foot of the page is not included here; it lists the data, methods and references behind the numbers.")
note.runs[0].font.color.rgb = GREY

doc.save(OUT / "SHIVER_script.docx")
(OUT / "SCRIPT.md").write_text("\n".join(md))
print(OUT / "SHIVER_script.docx", OUT / "SCRIPT.md", len(story["beats"]), "sections")

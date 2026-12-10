#!/usr/bin/env python3
"""Mevzuat dosyasındaki (Word .doc/.docx veya PDF) tüm tabloları çıkarır.

Kullanım:
  python3 -I scripts/tablo_cikar.py DOSYA CIKTI_KLASORU

Çıktı:
  CIKTI_KLASORU/tablolar.json  -> [{no, sayfa(pdf), baslik_tahmini, rows:[[...]]}, ...]
  CIKTI_KLASORU/onizleme.md    -> kontrol için okunur önizleme

Tablolar uygulamaya doğrudan girmez: önizleme kullanıcıyla kontrol edilir, onaylananlar
app/data/tables/*.json biçimine elle/yarı otomatik dönüştürülür.
"""
import json
import os
import re
import subprocess
import sys
import tempfile


def clean(s):
    return " ".join((s or "").replace("\xa0", " ").split())


NOTE_RE = re.compile(r"^(\(\*+\)|\*+|\(?[a-zçğıöşü]\)\s|not\s*[:\-]|açıklama\s*:)", re.I)


def docx_tables(path):
    import docx  # python-docx

    d = docx.Document(path)
    body = d.element.body
    out = []
    recent = []  # önceki tablodan bu yana gelen paragraflar
    for child in body.iterchildren():
        tag = child.tag.split("}")[-1]
        if tag == "p":
            t = clean("".join(n.text or "" for n in child.iter() if n.tag.endswith("}t")))
            if t:
                recent = (recent + [t])[-6:]
                # Tablonun hemen altındaki dipnotlar: "(*) ...", "* ...", "(a) ...", "Not: ..."
                if out and len(recent) <= 3 and NOTE_RE.match(t) and not any(re.search(r"\btablo\s*\d", x, re.I) for x in recent[:-1]):
                    out[-1].setdefault("notlar", []).append(t)
        elif tag == "tbl":
            tbl = docx.table.Table(child, d)
            rows = []
            for r in tbl.rows:
                cells = []
                prev = None
                for c in r.cells:
                    # Birleştirilmiş hücreler python-docx'te tekrar eder: aynı hücreyi bir kez al
                    if prev is not None and c._tc is prev:
                        continue
                    prev = c._tc
                    cells.append(clean(c.text))
                rows.append(cells)
            out.append({"no": len(out) + 1, "baslik_tahmini": docx_title(recent)[:240], "rows": rows})
            recent = []
    return out


def docx_title(recent):
    # Başlık birkaç satıra bölünmüş olabilir: son "Tablo ..." satırından sonuna kadar birleştir.
    for i in range(len(recent) - 1, -1, -1):
        if re.search(r"\btablo\b", recent[i], re.I) and len(recent) - i <= 3:
            return " ".join(recent[i:])
    return recent[-1] if recent else ""


def pdf_tables(path):
    import pdfplumber

    out = []
    with pdfplumber.open(path) as pdf:
        for i, page in enumerate(pdf.pages, 1):
            text_lines = (page.extract_text() or "").splitlines()
            for t in page.extract_tables():
                rows = [[clean(c) for c in r] for r in t if any(c for c in r)]
                if rows:
                    out.append({"no": len(out) + 1, "sayfa": i, "baslik_tahmini": " / ".join(l for l in text_lines if "Tablo" in l)[:200], "rows": rows})
    return out


def html_tables(path):
    from html.parser import HTMLParser

    raw = open(path, "rb").read()
    encs = ("utf-16",) if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ()
    for enc in encs + ("utf-8", "windows-1254", "iso-8859-9"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue

    class P(HTMLParser):
        def __init__(self):
            super().__init__()
            self.tables, self.stack, self.last, self.buf = [], [], "", ""

        def handle_starttag(self, tag, attrs):
            if tag == "table":
                self.stack.append({"rows": [], "baslik": self.last})
            elif tag == "tr" and self.stack:
                self.stack[-1]["rows"].append([])
            elif tag in ("td", "th") and self.stack:
                self.buf = ""
            elif tag == "br":
                self.buf += " "

        def handle_endtag(self, tag):
            if tag in ("td", "th") and self.stack and self.stack[-1]["rows"]:
                self.stack[-1]["rows"][-1].append(clean(self.buf))
                self.buf = ""
            elif tag == "table" and self.stack:
                t = self.stack.pop()
                rows = [r for r in t["rows"] if any(r)]
                if rows:
                    self.tables.append({"no": len(self.tables) + 1, "baslik_tahmini": t["baslik"][:200], "rows": rows})

        def handle_data(self, data):
            if self.stack:
                self.buf += data
            elif clean(data):
                self.last = clean(data)

    p = P()
    p.feed(text)
    return p.tables


def to_docx(path, tmp):
    subprocess.run(["soffice", "--headless", "--convert-to", "docx", "--outdir", tmp, path], check=True, capture_output=True, timeout=180)
    base = os.path.splitext(os.path.basename(path))[0] + ".docx"
    return os.path.join(tmp, base)


def looks_html(path):
    head = open(path, "rb").read(2048)
    if head[:2] in (b"\xff\xfe", b"\xfe\xff"):
        head = head.decode("utf-16", "ignore").encode()
    return b"<html" in head.lower() or b"<!doctype html" in head.lower()


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    src, outdir = sys.argv[1], sys.argv[2]
    os.makedirs(outdir, exist_ok=True)
    ext = os.path.splitext(src)[1].lower()
    with tempfile.TemporaryDirectory() as tmp:
        if ext == ".pdf":
            tables = pdf_tables(src)
        elif ext in (".htm", ".html") or looks_html(src):  # mevzuat.gov.tr bazı .doc dosyalarını HTML olarak verir
            tables = html_tables(src)
        else:
            p = src if ext == ".docx" else to_docx(src, tmp)  # .doc, .htm, .rtf, .odt
            tables = docx_tables(p)
    with open(os.path.join(outdir, "tablolar.json"), "w", encoding="utf-8") as f:
        json.dump(tables, f, ensure_ascii=False, indent=1)
    with open(os.path.join(outdir, "onizleme.md"), "w", encoding="utf-8") as f:
        f.write(f"# {os.path.basename(src)} – {len(tables)} tablo\n\n")
        for t in tables:
            f.write(f"## Tablo #{t['no']}" + (f" (sayfa {t['sayfa']})" if t.get("sayfa") else "") + f"\nÖnceki metin: {t['baslik_tahmini']}\n\n")
            w = max(len(r) for r in t["rows"])
            for j, r in enumerate(t["rows"]):
                r = r + [""] * (w - len(r))
                f.write("| " + " | ".join(c.replace("|", "/") for c in r) + " |\n")
                if j == 0:
                    f.write("|" + "---|" * w + "\n")
            for n in t.get("notlar", []):
                f.write(f"\n> {n}\n")
            f.write("\n")
    print(f"{len(tables)} tablo çıkarıldı → {outdir}")


if __name__ == "__main__":
    main()

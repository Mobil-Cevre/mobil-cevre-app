"""tablo_cikar.py çıktısını uygulamanın yerleşik tablo biçimine çevirir.

Kullanım:
  python3 -I scripts/mevzuat_tablolari.py AYAR.json CIKTI.json

AYAR.json:
  {
    "kaynak": "tablolar.json",          # tablo_cikar.py çıktısı (AYAR.json'a göre göreli)
    "id": "skky",                       # tablo kimliklerinin öneki
    "mevzuat": "Su Kirliliği Kontrolü Yönetmeliği",
    "rg": "31/12/2004-25687 (son değişiklik: 23/10/2025-33056)",
    "dosya": "mevzuat.gov.tr 7.5.7221 Ek",
    "dogrulama": "2026-12-10",
    "atla": [3, 4],                     # alınmayacak tablo numaraları (tablo_cikar sırası)
    "gruplar": {"Tablo 23": "katiatik"}, # başlık önekine göre grup (varsayılan "atiksu")
    "duzeltmeler": {"58": {"baslik": "...", "notlar": ["..."], "neden": "..."}}
  }

Değerler olduğu gibi alınır; hiçbir sayı değiştirilmez. Yalnızca birim parametre adının sonunda
parantez içindeyse ayrı "Birim" sütununa taşınır (deşarj hesabındaki limit aktarımı için).
"""
import json
import os
import re
import sys

UNIT_RE = re.compile(r"^(.*?)\s*\(([^()]*(?:/L|/l|˚C|°C|µs/cm|µS/cm)[^()]*)\)\s*(\**)\s*$")


def tablo_no(title):
    m = re.search(r"tablo\s*[-:]?\s*(\d+(?:\s*\.\s*\d+)*(?:\s*\.?\s*[a-z]\b)?)", title, re.I)
    return re.sub(r"\s+", "", m.group(1)) if m else ""


def clean_title(t):
    t = re.sub(r"\s+", " ", t).strip()
    # Büyük harfli başlıkları (TABLO 8: CAM SANAYİİ ...) olduğu gibi bırak; yalnız baştaki "TABLO" kelimesini düzelt
    return re.sub(r"^TABLO\b", "Tablo", t)


def split_units(rows):
    """[Parametre (birim), değer...] → [Parametre, birim, değer...]; başlık satırına 'Birim' eklenir."""
    head, body = rows[0], rows[1:]
    out = [[head[0], "Birim", *head[1:]]]
    for r in body:
        m = UNIT_RE.match(r[0])
        if m:
            out.append([(m.group(1) + m.group(3)).strip(), m.group(2), *r[1:]])
        else:
            out.append([r[0], "", *r[1:]])
    return out


def main():
    cfg_path, out_path = sys.argv[1], sys.argv[2]
    cfg = json.load(open(cfg_path, encoding="utf-8"))
    base = os.path.dirname(os.path.abspath(cfg_path))
    src = json.load(open(os.path.join(base, cfg["kaynak"]), encoding="utf-8"))
    atla = set(cfg.get("atla", []))
    fixes = cfg.get("duzeltmeler", {})
    out = []
    for t in src:
        if t["no"] in atla:
            continue
        fx = fixes.get(str(t["no"]), {})
        title = clean_title(fx.get("baslik") or t.get("baslik_tahmini") or f"Tablo #{t['no']}")
        rows = [list(r) for r in t["rows"]]
        w = max(len(r) for r in rows)
        rows = [r + [""] * (w - len(r)) for r in rows]
        head = [h.strip() for h in rows[0]]
        kind = "genel"
        if w >= 3 and re.match(r"(?i)parametre", head[0]):
            if re.match(r"(?i)birim", head[1]):
                kind = "limit"
            elif sum(1 for r in rows[1:] if UNIT_RE.match(r[0])) >= max(2, (len(rows) - 1) // 2):
                rows = split_units(rows)
                kind = "limit"
        no = tablo_no(title)
        group = "atiksu"
        for pre, g in cfg.get("gruplar", {}).items():
            if re.match(r"(?i)" + re.escape(pre) + r"\b", title):
                group = g
        notes = list(fx.get("notlar") or t.get("notlar") or [])
        src_note = cfg.get("dosya", "")
        if fx.get("neden"):
            src_note += " · Düzeltme: " + fx["neden"]
        out.append(
            {
                "id": f"{cfg['id']}-{no or t['no']}".lower().replace(" ", ""),
                "title": title,
                "group": group,
                "kind": kind,
                "source": {"mevzuat": cfg["mevzuat"], "tablo": f"Tablo {no}" if no else "", "rg": cfg.get("rg", ""), "not": src_note},
                "columns": rows[0],
                "rows": rows[1:],
                "notes": notes,
                "verified": cfg.get("dogrulama", ""),
            }
        )
    ids = [t["id"] for t in out]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        sys.exit(f"Aynı kimlik birden fazla: {sorted(dup)}")
    json.dump(out, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    kinds = {k: sum(1 for t in out if t["kind"] == k) for k in ("limit", "genel")}
    print(f"{len(out)} tablo → {out_path} ({kinds['limit']} limit, {kinds['genel']} genel)")


if __name__ == "__main__":
    main()

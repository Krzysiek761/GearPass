"""Build the individual Moodle submission from verified browser screenshots."""
import argparse
from pathlib import Path
from xml.sax.saxutils import escape

from PIL import Image
from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

REPO = "https://github.com/Krzysiek761/GearPass"
LIVE = "https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/"
FONT = Path("/usr/share/fonts/truetype/dejavu")
for alias, file in (("Text", "DejaVuSans.ttf"), ("Strong", "DejaVuSans-Bold.ttf")):
    pdfmetrics.registerFont(TTFont(alias, str(FONT / file)))
INK = colors.HexColor("#18232b")
TEAL = colors.HexColor("#195466")
GRAY = colors.HexColor("#42515c")
RULE = colors.HexColor("#cfd6da")
TEXT = ParagraphStyle("own", fontName="Text", fontSize=10.4, leading=14.1, textColor=INK)
CAP = ParagraphStyle("cap", fontName="Text", fontSize=9.0, leading=12.8, textColor=GRAY)
M = 30
SECTIONS = [
    ("README i zespół projektu",
     "Opisałem cel aplikacji GearPass i zakres prac każdego członka zespołu. Zestawiłem stos technologiczny oraz dodałem odnośniki do aplikacji i wyników CI.",
     "README projektu GearPass. Cel aplikacji i podział ról w zespole."),
    ("Architektura aplikacji w Azure",
     "W README narysowałem w Mermaid drogę żądania od przeglądarki przez Caddy i FastAPI do PostgreSQL. Oznaczyłem porty między warstwami i pokazałem, jak telemetria trafia do Log Analytics.",
     "Diagram Mermaid osadzony w README. Przepływ żądań w Azure i monitoring usług."),
    ("Specyfikacja REST API",
     "Porównałem trasy w kodzie FastAPI z tabelą w README. Opisałem dane wejściowe, kody odpowiedzi i nagłówek X-GearPass-Key wymagany przy zapisie w trybie z PostgreSQL.",
     "Tabela operacji REST z parametrami, autoryzacją i kodami odpowiedzi."),
    ("Uruchomienie lokalne i wersja online",
     "Ułożyłem instrukcję od sklonowania repozytorium po uruchomienie lokalnego katalogu. Przetestowałem tę sekwencję w Ubuntu z Pythonem 3.12 i Node.js 24. Po 13 s katalog, API i opis OpenAPI odpowiadały poprawnie. Wskazałem też adres wdrożenia w Azure.",
     "Instrukcja uruchomienia aplikacji na lokalnym komputerze."),
    ("Konfiguracja i porządek w repozytorium",
     "Przygotowałem szablon .env.example z pustymi zmiennymi i uzupełniłem reguły .gitignore. Sprawdziłem historię plików tekstowych pod kątem przypadkowo zapisanych sekretów.",
     "Drzewo plików projektu z przykładową konfiguracją środowiska."),
]


def line(c, x, y, value, font="Text", size=10, color=INK):
    c.setFillColor(color)
    c.setFont(font, size)
    c.drawString(x, y, value)


def par(c, text, style, x, top, width, draw=True):
    item = Paragraph(escape(text), style)
    _, h = item.wrap(width, 10_000)
    if draw:
        item.drawOn(c, x, top - h)
    return h


def entry(c, n, section, img, caption, size, index, total, sha, live, draw):
    width, height = size
    content_width = width - 2*M
    title, contribution, _ = section
    if draw:
        c.setPageSize(size)
        line(c, M, height-28, "GearPass  /  Projekt zespołowy  /  Blok 13", "Strong", 9.8, TEAL)
        c.setFillColor(GRAY)
        c.setFont("Text", 9)
        c.drawRightString(width-M, height-28, "Krzysztof Wojtkowiak, nr albumu 94750")
        c.setStrokeColor(RULE)
        c.line(M, height-37, width-M, height-37)
        line(c, M, height-62, f"E{n}. {title}", "Strong", 18.5)
        line(c, M, height-81, "Mój wkład", "Strong", 9.5, TEAL)
    top = height-86
    top -= par(c, contribution, TEXT, M, top, content_width, draw) + 10
    cap_h = par(c, caption, CAP, M, top, content_width, False)
    max_image_height = top - 48 - cap_h - 8
    with Image.open(img) as pic:
        pixel_w, pixel_h = pic.size
    iw = min(content_width, max_image_height*pixel_w/pixel_h)
    if not draw:
        return iw
    ih = iw*pixel_h/pixel_w
    xx = (width-iw)/2
    yy = top-ih
    c.drawImage(str(img), xx, yy, iw, ih, mask="auto")
    c.setLineWidth(.48)
    c.setStrokeColor(RULE)
    c.rect(xx, yy, iw, ih, stroke=1, fill=0)
    par(c, caption, CAP, xx, yy-5, width-M-xx, True)
    c.setStrokeColor(RULE)
    c.line(M, 34, width-M, 34)
    links = [("README w GitHub", f"{REPO}/blob/{sha}/README.md")]
    if n == 4:
        links.append(("Aplikacja w Azure", live))
    if n == 5:
        links = [("Pliki repozytorium", f"{REPO}/tree/{sha}"),
                 ("Szablon .env.example", f"{REPO}/blob/{sha}/.env.example")]
    x = M
    for label, url in links:
        lw = pdfmetrics.stringWidth(label, "Text", 9)
        line(c, x, 20, label, size=9, color=TEAL)
        c.setStrokeColor(TEAL)
        c.setLineWidth(.35)
        c.line(x, 18.8, x+lw, 18.8)
        c.linkURL(url, (x, 16, x+lw, 30), relative=0, thickness=0)
        x += lw + 23
    c.setFillColor(GRAY)
    c.setFont("Text", 9)
    c.drawRightString(width-M, 20, f"{index} / {total}")
    if img.stem == f"E{n}":
        c.bookmarkPage(f"E{n}")
        c.addOutlineEntry(f"E{n}. {title}", f"E{n}")
    c.showPage()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--sha", required=True, help="Git revision of the documented README")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--live", help="Public URL selected in README")
    parser.add_argument("--metadata", type=Path, help="Screenshot provenance and live HTTP checks")
    parser.add_argument("--captions", type=Path, help="Optional UTF-8 JSON object mapping PNG stems to captions")
    args = parser.parse_args()
    import json
    captions = json.loads(args.captions.read_text()) if args.captions else {}
    metadata_path = args.metadata or (args.evidence / "metadata.json")
    metadata = json.loads(metadata_path.read_text()) if metadata_path.is_file() else {}
    diagram = metadata.get("captions", {}).get("diagram")
    if diagram and isinstance(diagram, str):
        captions.setdefault("E2", diagram)
    checks = metadata.get("checks", {})
    active = next((checks[key] for key in ("vm/", "f1/") if key in checks
                   and str(checks[key].get("http")) == "200" and checks[key].get("gearpass")), {})
    live = args.live or active.get("url") or LIVE
    if active and not args.live:
        health = checks.get("vm/health", {}).get("body", {}) if active is checks.get("vm/") else {}
        detail = " Sonda /health potwierdziła gotowość PostgreSQL (database: UP)." if health.get("database") == "UP" else ""
        captions.setdefault("E4b", f"Publiczny katalog pod adresem {live} zwrócił HTTP 200."+detail)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    pages = []
    optional = {"E4b":"Aplikacja GearPass pod publicznym adresem w Azure.",
                "E5b":"Zawartość przykładowego pliku .env.example."}
    for n, section in enumerate(SECTIONS, 1):
        png = args.evidence / f"E{n}.png"
        assert png.is_file(), f"Missing required screenshot: {png}"
        for path in [png] + sorted(args.evidence.glob(f"E{n}[a-z].png")):
            with Image.open(path) as pic:
                pic.verify()
            cap = captions.get(path.stem, section[2] if path == png else optional.get(path.stem, section[2]))
            pages.append((n, section, path, cap))
    c = Canvas(str(args.output), pagesize=A4, pageCompression=1)
    c.setTitle("GearPass. Blok 13. Dokumentacja projektu")
    c.setAuthor("Krzysztof Wojtkowiak")
    c.setSubject("Dokumentacja, architektura i README aplikacji GearPass.")
    for i, (n, sec, img, cap) in enumerate(pages, 1):
        def draw(size, render):
            return entry(c, n, sec, img, cap, size, i, len(pages), args.sha, live, render)
        size = A4 if draw(A4, False) > 1.08*draw(landscape(A4), False) else landscape(A4)
        draw(size, True)
    c.save()
    doc = PdfReader(str(args.output))
    assert len(doc.pages) == len(pages) and len(doc.outline) == 5
    for page, (n, _, _, _) in zip(doc.pages, pages):
        text = page.extract_text()
        assert "Krzysztof Wojtkowiak" in text and "Mój wkład" in text and f"E{n}." in text
        assert len(page.images) == 1 and len(page["/Annots"]) >= 1
    print(f"{args.output.name}, {len(pages)} stron, {args.output.stat().st_size} B")


if __name__ == "__main__":
    main()

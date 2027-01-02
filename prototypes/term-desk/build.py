"""Build Term Desk: inject a glossary JSON into template.html and write index.html.

    python3 build.py                      # uses sample-glossary.json (made-up data)
    python3 build.py my-glossary.json     # uses your own glossary

The JSON is {"cats": [...], "terms": [...]}; see sample-glossary.json for the fields.
Real company glossaries stay out of git: *.local.json and index.html are ignored.
"""
import json, pathlib, sys
here = pathlib.Path(__file__).parent
src = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else here / "sample-glossary.json"
data = json.loads(src.read_text(encoding="utf-8"))
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
html = (here / "template.html").read_text(encoding="utf-8").replace("/*__DATA__*/", blob, 1)
(here / "index.html").write_text(html, encoding="utf-8")
print(f"index.html: {len(html):,} bytes, {len(data['terms'])} terms from {src.name}")

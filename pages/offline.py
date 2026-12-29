import base64
import gzip
from html import escape
import json
from pathlib import Path
import re

from build import add_chat, build, OUTPUT, PAGES


def encode(data):
    return base64.b64encode(data).decode("ascii")


def read(path):
    return path.read_text(encoding="utf-8")


def packed_worker():
    names = ["engine.json", "inbox.db"]
    for row in read(PAGES / "runtime.sha256").splitlines():
        name = row.split()[-1]
        if not name.endswith(".txt"):
            names.append("python/" + name)
    assets = {name: encode((OUTPUT / name).read_bytes()) for name in names}
    code = "\n".join(
        (
            "const payload = " + json.dumps(assets) + ";",
            read(PAGES / "packed-worker.js"),
            read(OUTPUT / "worker.js"),
        )
    )
    return encode(gzip.compress(code.encode(), compresslevel=6, mtime=0))


def bundle():
    html = read(OUTPUT / "index.html")
    html = html.replace('href="./"', 'href=""')
    html = html.replace(
        '<link rel="stylesheet" href="./style.css" />',
        "<style>" + read(OUTPUT / "style.css") + "</style>",
    )
    for name, content_type in (
        ("icon.svg", "image/svg+xml"),
        ("returns-triage.json", "application/json"),
    ):
        uri = "data:" + content_type + ";base64," + encode((OUTPUT / name).read_bytes())
        html = html.replace('href="./' + name + '"', 'href="' + uri + '"')
    licenses = ["LICENSE", "python/LICENSE.txt", "python/PYTHON-LICENSE.txt"]
    terms = "\n\n".join(escape(read(OUTPUT / name)) for name in licenses)
    html = html.replace(
        '<section id="workflow-view" hidden>',
        '<section id="workflow-view" hidden>'
        "<details><summary>Offline licenses · ReturnOps, Pyodide and Python</summary>"
        '<pre style="white-space:pre-wrap;overflow-wrap:anywhere">'
        + terms
        + "</pre></details>",
    )
    scripts = re.compile(r'<script src="\./([a-z]+\.js)" defer></script>')
    files = {
        "./" + name: encode((OUTPUT / name).read_bytes())
        for name in ("initial.json", "evaluation.json")
    }
    files["worker"] = packed_worker()
    tags = [
        '<script type="application/json" id="embedded-files">'
        + json.dumps(files)
        + "</script>"
    ]
    for script in [
        PAGES / "offline.js",
        *(OUTPUT / name for name in scripts.findall(html)),
    ]:
        code = read(script).replace("</script", r"<\/script")
        tags.append("<script>" + code + "</script>")
    html = scripts.sub("", html)
    target = OUTPUT / "ReturnOps.html"
    target.write_text(
        html.replace("</body>", "\n".join(tags) + "</body>"), encoding="utf-8"
    )
    index = OUTPUT / "index.html"
    section = '<section id="workflow-view" hidden>'
    link = '<a class="text-button" href="./ReturnOps.html" download="ReturnOps.html">Download offline demo · 10 MB</a>'
    index.write_text(read(index).replace(section, section + link), encoding="utf-8")
    print(target)


if __name__ == "__main__":
    build(chat=False)
    bundle()
    add_chat()

import base64
import gzip
from html import escape
import json
import os
from pathlib import Path
import re
import shutil

from build import build, OUTPUT, PAGES


def encode(data):
    return base64.b64encode(data).decode("ascii")


def read(path):
    return path.read_text(encoding="utf-8")


def hosted(html, endpoint):
    if not endpoint:
        return html
    if not re.fullmatch(r"https://(?:[a-z0-9-]+\.)+[a-z]{2,}/draft", endpoint):
        raise ValueError("Expected an HTTPS draft endpoint")
    return html.replace(
        '<section id="live-view"',
        f'<section id="live-view" data-drafts="{endpoint}"',
        1,
    )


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
    html = html.replace(
        '<link rel="stylesheet" href="./ai/style.css" />',
        "<style>" + read(OUTPUT / "ai/style.css") + "</style>",
    )
    study = read(OUTPUT / "study.css")
    for font in ("geist", "geist-mono"):
        uri = "data:font/woff2;base64," + encode(
            (OUTPUT / (font + ".woff2")).read_bytes()
        )
        study = re.sub(
            r'url\(["\x27]?(?:\./)?' + font + r'\.woff2["\x27]?\)',
            "url(" + uri + ")",
            study,
        )
    html = html.replace(
        '<link rel="stylesheet" href="./study.css" />', "<style>" + study + "</style>"
    )
    chat = read(OUTPUT / "ai/chat.js").replace("</script", r"<\/script")
    html = html.replace(
        '<script type="module" src="./ai/chat.js"></script>',
        '<script type="module">' + chat + "</script>",
    )
    workflow = encode((OUTPUT / "returns-triage.json").read_bytes())
    html = html.replace(
        'href="./returns-triage.json"',
        f'href="data:application/json;base64,{workflow}"',
    )
    licenses = [
        "LICENSE",
        "python/LICENSE.txt",
        "python/PYTHON-LICENSE.txt",
        "geist-LICENSE.txt",
        "geist-mono-LICENSE.txt",
    ]
    terms = "\n\n".join(escape(read(OUTPUT / name)) for name in licenses)
    html = html.replace(
        '<section id="workflow-view" hidden>',
        '<section id="workflow-view" hidden>'
        "<details><summary>Offline licenses · Second Turn, Pyodide, Python and Geist</summary>"
        '<pre style="white-space:pre-wrap;overflow-wrap:anywhere">'
        + terms
        + "</pre></details>",
    )
    scripts = re.compile(r'<script src="\./([a-z]+\.js)" defer></script>')
    files = {
        "./" + name: encode((OUTPUT / name).read_bytes())
        for name in (
            "initial.json",
            "evaluation.json",
            "ai/returns.bin",
            "lab.json",
            "library.json",
        )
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
    shutil.copyfile(target, OUTPUT / "Second-Turn.html")
    index = OUTPUT / "index.html"
    section = '<section id="workflow-view" hidden>'
    link = '<a class="text-button" href="./Second-Turn.html" download="Second-Turn.html">Download offline demo</a>'
    linked = hosted(read(index), os.environ.get("RETURNOPS_DRAFT_URL"))
    index.write_text(linked.replace(section, section + link), encoding="utf-8")
    print(target)


if __name__ == "__main__":
    build()
    bundle()

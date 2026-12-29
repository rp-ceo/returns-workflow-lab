"""Build an isolated browser demo from a clean set of fictional tickets."""

import base64
import gzip
import hashlib
from html import escape
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from analytics.report import evidence, totals
from evaluate import scorecards
from catalog import catalog
from operations import Operations
from workflow import Store, load_data, load_samples

PAGES = ROOT / "pages"
OUTPUT = ROOT / "runtime/site"
RUNTIME = ROOT / "runtime/pyodide"
CDN = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"
LICENSES = {
    "LICENSE.txt": "https://raw.githubusercontent.com/pyodide/pyodide/0.27.7/LICENSE",
    "PYTHON-LICENSE.txt": "https://raw.githubusercontent.com/python/cpython/v3.12.7/LICENSE",
}


def runtime():
    RUNTIME.mkdir(exist_ok=True, parents=True)
    for line in (PAGES / "runtime.sha256").read_text(encoding="utf-8").splitlines():
        expected, name = line.split()
        file = RUNTIME / name
        if (
            not file.exists()
            or hashlib.sha256(file.read_bytes()).hexdigest() != expected
        ):
            url = LICENSES.get(name, CDN + name)
            subprocess.run(
                ["curl", "-fsSL", "--retry", "3", url, "-o", str(file)], check=True
            )
        if hashlib.sha256(file.read_bytes()).hexdigest() != expected:
            raise RuntimeError(f"Checksum mismatch for {name}")
        shutil.copyfile(file, OUTPUT / "python" / name)
        if name == "pyodide.asm.wasm":
            (OUTPUT / "python" / "core.bin").write_bytes(
                gzip.compress(file.read_bytes(), compresslevel=6, mtime=0)
            )


def seed():
    policy, orders = load_data()
    samples = load_samples()
    with tempfile.TemporaryDirectory() as folder:
        db = Path(folder) / "inbox.db"
        store = Store(db)
        ops = Operations(store)
        for ticket in reversed(samples[:15]):
            store.process(ticket, "demo")
        queue = ops.page()
        shutil.copyfile(db, OUTPUT / "inbox.db")
    (OUTPUT / "evaluation.json").write_text(json.dumps(scorecards()), encoding="utf-8")
    state = {
        "policy": policy,
        **queue,
        "samples": samples,
        "live_available": False,
        "order_count": len(orders),
        "evaluation": None,
    }
    (OUTPUT / "initial.json").write_text(json.dumps(state), encoding="utf-8")


def case_study(html):
    library = {}
    files = [
        "LICENSE",
        "training/train.py",
        "training/README.md",
        "automation/n8n/returns-triage.json",
        "gateway/draft.mjs",
        "pages/worker.js",
        "pages/handoff.py",
        "pages/ai/model.mjs",
        "analytics/export.py",
        "analytics/report.py",
        "analytics/README.md",
        "analytics/schema.sql",
        "analytics/probe.py",
        "data/probe.json",
        "evaluate.py",
        "drafts.py",
        "data/policy.json",
        "shop_api.py",
        "data/customer-cases.json",
        "data/stress.json",
        "data/holdout.json",
        "data/contrasts.json",
        "workflow.py",
        "signals.py",
        "inbox.py",
        "intent.py",
        "routing.py",
        "app.py",
        "operations.py",
        "decisions.py",
    ]
    for pattern in (
        "tests/test_*.py",
        "docs/*.md",
        "research/*.md",
        "research/*.csv",
        "pages/ai/*.mjs",
        "analytics/queries/*.sql",
        "pages/case/*.mjs",
    ):
        files.extend(p.relative_to(ROOT).as_posix() for p in ROOT.glob(pattern))
    for path in sorted(set(files)):
        if (ROOT / path).is_file():
            library[path] = (ROOT / path).read_text(encoding="utf-8")
    (OUTPUT / "library.json").write_text(
        json.dumps(library, ensure_ascii=False), encoding="utf-8"
    )
    reports = evidence()
    (OUTPUT / "lab.json").write_text(
        json.dumps(reports, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    assets = ROOT / "assets"
    for item in assets.iterdir():
        if item.is_file():
            shutil.copyfile(item, OUTPUT / item.name)
    marks = {
        name: (assets / (name + ".svg"))
        .read_text()
        .replace("<svg ", '<svg aria-hidden="true" ')
        for name in ("turn", "boots")
    }
    rows = reports["holdout"]["rows"]
    rules = totals(rows, "rules")
    current = totals(rows, "classifier")
    values = {
        "logo": marks["turn"],
        "boots": marks["boots"],
        "mandatory": current["mandatory"],
        "caught": current["mandatory"] - current["missed"],
        "rule_extra": rules["extra"],
        "class_extra": current["extra"],
        "routine": current["routine"],
        "rule_pct": 100 * rules["extra"] / rules["routine"],
        "class_pct": 100 * current["extra"] / current["routine"],
    }
    shell = (PAGES / "case/shell.html").read_text()
    for name, value in values.items():
        shell = shell.replace("{{" + name + "}}", str(value))
    if "{{" in shell:
        raise ValueError("Unresolved case study data")
    subprocess.run(
        [
            str(ROOT / "node_modules/.bin/esbuild"),
            "pages/case/style.css",
            "--minify",
            "--outfile=runtime/site/study.css",
        ],
        cwd=ROOT,
        check=True,
    )
    return html.replace("<body>", "<body>" + shell).replace(
        "</head>", '<link rel="stylesheet" href="./study.css" /></head>'
    )


def add_chat():
    target = OUTPUT / "ai"
    target.mkdir(exist_ok=True)
    for name in ("LFM-LICENSE.txt", "style.css", "model.mjs", "returns.bin"):
        shutil.copyfile(PAGES / "ai" / name, target / name)
    subprocess.run(
        [
            str(ROOT / "node_modules/.bin/esbuild"),
            "pages/ai/chat.mjs",
            "--bundle",
            "--format=esm",
            "--target=es2022",
            "--external:./model.mjs",
            "--minify",
            "--legal-comments=none",
            "--outfile=runtime/site/ai/chat.js",
        ],
        cwd=ROOT,
        check=True,
    )
    modules = ROOT / "node_modules/@wllama"
    for name, asset in {
        "wllama.js": "wllama/esm/index.min.js",
        "wllama.wasm": "wllama/esm/wasm/wllama.wasm",
        "compat.wasm": "wllama-compat/wasm/wllama.wasm",
        "LICENSE.txt": "wllama/LICENCE",
    }.items():
        shutil.copyfile(modules / asset, target / name)

    options = []
    for reference, order in load_data()[1].items():
        status = order["status"].replace("_", " ").capitalize()
        label = f"{reference} · {status} · €{order['total_eur']}"
        options.append(
            f'<option value="{escape(reference)}" data-sender="{escape(order["customer_email"])}">'
            f"{escape(label)}</option>"
        )
    view = (PAGES / "ai/view.html").read_text(encoding="utf-8")
    view = view.replace("{{orders}}", "\n".join(options))
    config = json.dumps(catalog(), separators=(",", ":")).replace("<", "\\u003c")
    view += '<script id="chat-catalog" type="application/json">' + config + "</script>"
    index = OUTPUT / "index.html"
    html = index.read_text(encoding="utf-8")
    html = html.replace(
        "</head>",
        '<script>if(!location.hash || location.hash==="#live" || location.hash==="#playground"){'
        'document.documentElement.classList.add("chat-first");'
        'if(location.protocol!=="file:")window.chatDownload=fetch("./ai/returns.bin").catch(()=>null)'
        "}</script>"
        '<link rel="stylesheet" href="./ai/style.css" />'
        '<script type="module" src="./ai/chat.js"></script></head>',
    )
    html = html.replace(
        '<div class="merchant">',
        '<div class="merchant"><button class="nav-item" data-view="live" '
        'id="try-ai">Try live AI</button>',
    )
    section = '<section id="queue-view">'
    index.write_text(
        case_study(html.replace(section, view + section)), encoding="utf-8"
    )


def build(*, chat=True):
    OUTPUT.parent.mkdir(exist_ok=True)
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    (OUTPUT / "python").mkdir(parents=True)
    runtime()
    seed()
    files = [
        "intent.py",
        "signals.py",
        "routing.py",
        "decisions.py",
        "inbox.py",
        "data/examples.json",
        "data/receipts.json",
        "data/intents.json",
        "data/concerns.json",
        "drafts.py",
        "settings.py",
        "workflow.py",
        "operations.py",
        "orders.py",
        "data/tickets.json",
        "data/orders.json",
        "data/policy.json",
    ]
    bundle = {name: (ROOT / name).read_text(encoding="utf-8") for name in files}
    bundle["handoff.py"] = (PAGES / "handoff.py").read_text(encoding="utf-8")
    bundle["session.py"] = (PAGES / "session.py").read_text(encoding="utf-8")
    (OUTPUT / "engine.json").write_text(json.dumps(bundle), encoding="utf-8")
    for path in [
        ROOT / "web/app.js",
        ROOT / "web/queue.js",
        ROOT / "web/pilot.js",
        ROOT / "web/conversation.js",
        ROOT / "web/verification.js",
        ROOT / "web/style.css",
        ROOT / "automation/n8n/returns-triage.json",
        PAGES / "browser.js",
        PAGES / "worker.js",
        ROOT / "LICENSE",
    ]:
        shutil.copyfile(path, OUTPUT / path.name)
    html = (ROOT / "web/index.html").read_text(encoding="utf-8")
    icon = (ROOT / "assets/turn.svg").read_text(encoding="utf-8")
    encoded = base64.b64encode(icon.encode("utf-8")).decode("ascii")
    html = html.replace(
        "</head>",
        f'<link rel="icon" href="data:image/svg+xml;base64,{encoded}" /></head>',
    )
    html = html.replace('href="/style.css"', 'href="./style.css"')
    html = html.replace('href="/"', 'href="#live"')
    html = html.replace('href="/api/workflow"', 'href="./returns-triage.json"')
    for filename in ("queue.js", "conversation.js", "verification.js", "pilot.js"):
        html = html.replace(f'src="/{filename}"', f'src="./{filename}"')
    html = html.replace(
        '<script src="/app.js" defer></script>',
        '<script src="./browser.js" defer></script>\n'
        '<script src="./app.js" defer></script>',
    )
    (OUTPUT / "index.html").write_text(html, encoding="utf-8")
    if chat:
        add_chat()


if __name__ == "__main__":
    build()

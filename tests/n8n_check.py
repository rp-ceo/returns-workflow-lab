import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import Application, create_handler
from shop_api import sandbox_shop
from workflow import Store


def run_workflow(binary, folder, port, desk):
    source = ROOT / "automation/n8n/returns-triage.json"
    workflow = folder / "triage.json"
    workflow.write_text(
        source.read_text(encoding="utf-8").replace(
            "127.0.0.1:8765", f"127.0.0.1:{port}"
        ),
        encoding="utf-8",
    )
    env = {
        name: os.environ[name]
        for name in ("PATH", "SYSTEMROOT", "TMPDIR", "LANG")
        if name in os.environ
    }
    env.update(
        HOME=str(folder),
        N8N_USER_FOLDER=str(folder),
        N8N_DIAGNOSTICS_ENABLED="false",
        N8N_VERSION_NOTIFICATIONS_ENABLED="false",
        N8N_TEMPLATES_ENABLED="false",
        N8N_PERSONALIZATION_ENABLED="false",
        N8N_COMMUNITY_PACKAGES_ENABLED="false",
        N8N_RUNNERS_ENABLED="false",
        N8N_BLOCK_ENV_ACCESS_IN_NODE="true",
        N8N_LISTEN_ADDRESS="127.0.0.1",
    )

    def execute(*args):
        process = subprocess.run(
            [binary, *args],
            env=env,
            cwd=folder,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=100,
        )
        if process.returncode:
            raise RuntimeError(process.stdout.decode(errors="replace")[-1500:])

    execute("import:workflow", "--input=" + str(workflow))

    def check(expected):
        execute(
            "execute",
            "--id=" + json.loads(workflow.read_text(encoding="utf-8"))["id"],
            "--rawOutput",
        )
        observed = {
            run["ticket_id"]: [
                event["destination"]
                for event in run["activity"]
                if event["kind"] == "dispatch"
            ]
            for run in desk.ops.list_runs()
        }
        if observed != expected:
            raise AssertionError(observed)
        print("Queue receipts", observed, flush=True)

    initial = {"N8N-RETURN-001": ["draft_approval"], "N8N-REVIEW-001": ["exceptions"]}
    check(initial)
    check(initial)
    for ticket, action, note in (
        ("N8N-RETURN-001", "hold", "Check the item with the warehouse."),
        ("N8N-REVIEW-001", "mark_reviewed", "Team lead reviewed the value."),
    ):
        desk.ops.review(
            dict(
                mode="demo",
                ticket_id=ticket,
                action=action,
                note=note,
                event_id="test-" + ticket,
                expected_attempt=1,
                expected_revision=0,
            )
        )
    check(
        {
            "N8N-RETURN-001": ["draft_approval", "exceptions"],
            "N8N-REVIEW-001": ["exceptions"],
        }
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", default="n8n")
    args = parser.parse_args()
    path = shutil.which(args.binary)
    if not path:
        parser.error("Supply the path to the n8n CLI.")
    with tempfile.TemporaryDirectory() as location, sandbox_shop() as shop:
        folder = Path(location)
        desk = Application(
            store=Store(folder / "desk.db"), shop=shop, live_available=False
        )
        with ThreadingHTTPServer(("127.0.0.1", 0), create_handler(desk)) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                run_workflow(
                    str(Path(path).absolute()), folder, server.server_port, desk
                )
            finally:
                server.shutdown()
                worker.join(timeout=5)


if __name__ == "__main__":
    main()

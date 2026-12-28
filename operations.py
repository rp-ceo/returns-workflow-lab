"""Operator decisions and orchestration receipts, separate from model classification."""

import hashlib
from contextlib import closing
import json
import re
import sqlite3
from datetime import datetime, timezone

import inbox
from signals import fold
from decisions import DESTINATIONS, check_dispatch, next_review
from workflow import (
    TicketConflict,
    process_ticket,
    processing_failed,
    ticket_key,
    ticket_lock,
)


class Operations:
    def __init__(self, store):
        self.store = store

    def _base(self, db, mode, ticket_id):
        key = ticket_key(mode, ticket_id)
        row = db.execute("SELECT result FROM runs WHERE run_key=?", (key,)).fetchone()
        if not row:
            raise ValueError("Case not found. Process the request first.")
        return key, json.loads(row[0])

    def _events(self, db, key):
        return [
            json.loads(row[0])
            for row in db.execute(
                "SELECT event FROM ops_events WHERE run_key=? ORDER BY created_at,event_id",
                (key,),
            )
        ]

    @staticmethod
    def _compose(result, events, attempts):
        review, dispatch = inbox.status(result, events)
        return dict(
            result,
            attempt=result.get("attempt", 1),
            can_reprocess=processing_failed(result),
            attempts=attempts,
            activity=events,
            review=review,
            dispatch=dispatch,
            destination=DESTINATIONS.get(review["state"]),
            issue_name=inbox.issue_for(result),
        )

    @classmethod
    def _read(cls, db, keys=None, *, brief=False):
        if keys == []:
            return []
        args = keys or []
        where = (
            (" WHERE run_key IN (" + ",".join("?" for _ in keys) + ")") if keys else ""
        )
        runs = {
            key: json.loads(raw)
            for key, raw in db.execute(
                "SELECT run_key,result FROM runs"
                + where
                + " ORDER BY created_at DESC,run_key",
                args,
            )
        }
        events = {}
        for key, raw in db.execute(
            "SELECT run_key,event FROM ops_events"
            + where
            + " ORDER BY run_key,created_at,event_id",
            args,
        ):
            events.setdefault(key, []).append(json.loads(raw))
        attempts = {}
        if not brief or any(run.get("attempt", 1) > 1 for run in runs.values()):
            for key, raw in db.execute(
                "SELECT run_key,result FROM run_attempts"
                + where
                + " ORDER BY run_key,attempt",
                args,
            ):
                entry = json.loads(raw)
                if brief:
                    entry = {
                        name: entry.get(name)
                        for name in ("attempt", "created_at", "route", "reason")
                    }
                attempts.setdefault(key, []).append(entry)
        return [
            cls._compose(runs[k], events.get(k, []), attempts.get(k, []))
            for k in (keys or runs)
            if k in runs
        ]

    def decorate(self, result):
        key = ticket_key(result["mode"], result["ticket_id"])
        with closing(sqlite3.connect(self.store.path)) as db:
            db.execute("BEGIN")
            events = self._events(db, key)
            attempts = [
                json.loads(raw)
                for (raw,) in db.execute(
                    "SELECT result FROM run_attempts WHERE run_key=? ORDER BY attempt",
                    (key,),
                )
            ]
        return self._compose(
            result, events, attempts or [dict(result, attempt=result.get("attempt", 1))]
        )

    def list_runs(self):
        with closing(sqlite3.connect(self.store.path)) as db:
            db.execute("BEGIN")
            return self._read(db)

    def page(self, filters=None):
        with closing(sqlite3.connect(self.store.path)) as db:
            db.execute("BEGIN")
            keys, page = inbox.select_page(db, filters or {})
            return {"runs": self._read(db, keys, brief=True), "page": page}

    def get(self, payload):
        key = ticket_key(payload.get("mode"), payload.get("ticket_id"))
        with closing(sqlite3.connect(self.store.path)) as db:
            db.execute("BEGIN")
            rows = self._read(db, [key])
        if not rows:
            raise ValueError("No case with this ID.")
        return rows[0]

    def preview(self, limit):
        return inbox.preview(self.store.path, limit)

    def handoffs(self):
        with closing(sqlite3.connect(self.store.path)) as db:
            return [
                json.loads(row[0])
                for row in db.execute(
                    "SELECT receipt FROM handoffs ORDER BY created_at DESC, run_key LIMIT 20"
                )
            ]

    @staticmethod
    def _identity(payload, kind):
        if not isinstance(payload, dict):
            raise ValueError("An action must be an object.")
        event_id = payload.get("event_id")
        if not isinstance(event_id, str) or not re.fullmatch(
            r"[A-Za-z0-9_-]{8,120}", event_id
        ):
            raise ValueError(
                "Provide a stable event ID of 8-120 letters, digits, hyphens or underscores."
            )
        digest = hashlib.sha256(
            json.dumps({"kind": kind, "payload": payload}, sort_keys=True).encode()
        ).hexdigest()
        key = ticket_key(payload.get("mode"), payload.get("ticket_id"))
        return event_id, digest, key

    @staticmethod
    def _check_attempt(payload, result):
        expected = payload.get("expected_attempt", 1)
        if type(expected) is not int or expected != result.get("attempt", 1):
            raise TicketConflict(
                "This case has a newer processing attempt. Refresh before acting."
            )

    @staticmethod
    def _check_revision(payload, events, attempt):
        revision = sum(
            event["kind"] == "review" and event.get("attempt", 1) == attempt
            for event in events
        )
        expected = payload.get("expected_revision")
        if type(expected) is not int or expected != revision:
            raise TicketConflict(
                "Another decision changed this case. Refresh before reviewing it."
            )
        return revision

    def _record(self, payload, kind):
        event_id, digest, key = self._identity(payload, kind)
        with (
            ticket_lock(self.store.path, key),
            closing(sqlite3.connect(self.store.path, timeout=30)) as db,
            db,
        ):
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute(
                "SELECT payload_hash,event FROM ops_events WHERE event_id=?",
                (event_id,),
            ).fetchone()
            if existing:
                if digest != existing[0]:
                    raise TicketConflict(
                        "This event ID was already used with different content."
                    )
                return dict(json.loads(existing[1]), replayed=True)
            key, result = self._base(db, payload.get("mode"), payload.get("ticket_id"))
            self._check_attempt(payload, result)
            attempt = result.get("attempt", 1)
            now = datetime.now(timezone.utc).isoformat()
            event = {
                "event_id": event_id,
                "ticket_id": result["ticket_id"],
                "mode": result["mode"],
                "kind": kind,
                "attempt": attempt,
                "created_at": now,
            }
            events = self._events(db, key)
            current, _ = inbox.status(result, events)
            if kind == "ack":
                self._check_revision(payload, events, attempt)
                event.update(detail=payload["message"].strip())
            elif kind == "dispatch":
                target = check_dispatch(payload, current)
                event.update(
                    source="n8n",
                    destination=target,
                    detail="n8n routed this decision to " + target + ".",
                )
            else:
                revision = self._check_revision(payload, events, attempt)
                review = next_review(payload, result, current, revision)
                event.update(
                    actor="Demo operator",
                    action=payload["action"],
                    detail=review["note"] or "Draft approved. Nothing sent.",
                    review=review,
                )
            inbox.index_run(db, key, result, [*events, event])
            db.execute(
                "INSERT INTO ops_events VALUES (?,?,?,?,?)",
                (event_id, key, digest, json.dumps(event), now),
            )
            return dict(event, replayed=False)

    @staticmethod
    def _retry_replay(db, event_id, digest):
        row = db.execute(
            "SELECT payload_hash,run_key,event FROM ops_events WHERE event_id=?",
            (event_id,),
        ).fetchone()
        if row is None:
            return None
        if row[0] != digest:
            raise TicketConflict(
                "This event ID was already used with different content."
            )
        event = json.loads(row[2])
        result = db.execute(
            "SELECT result FROM run_attempts WHERE run_key=? AND attempt=?",
            (row[1], event["attempt"]),
        ).fetchone()
        return dict(json.loads(result[0]), replayed=True)

    def reprocess(self, payload, **options):
        return self._update(payload, "reprocess", **options)

    def follow_up(self, payload, **options):
        text = payload.get("message") if isinstance(payload, dict) else None
        if isinstance(text, str) and len(text) <= 100 and is_thanks(text):
            if set(payload) != {
                "mode",
                "ticket_id",
                "event_id",
                "expected_attempt",
                "expected_revision",
                "message",
            }:
                raise ValueError("Use the current case and the original shopper.")
            event = self._record(payload, "ack")
            with closing(sqlite3.connect(self.store.path)) as db:
                _, latest = self._base(db, payload["mode"], payload["ticket_id"])
            return dict(latest, acknowledged=True, replayed=event["replayed"])
        return self._update(payload, "followup", **options)

    def _update(self, payload, kind, **options):
        event_id, digest, key = self._identity(payload, kind)
        reply = kind == "followup"
        field = "message" if reply else "note"
        fields = {
            "event_id",
            "ticket_id",
            "mode",
            "expected_attempt",
            "expected_revision",
            field,
        }
        if set(payload) != fields:
            raise ValueError(
                "Supply only the case, mode, event ID, current attempt, revision and "
                + field
                + "."
            )
        note = payload[field]
        maximum = 4000 if reply else 1500
        if not isinstance(note, str) or not 1 <= len(note.strip()) <= maximum:
            raise ValueError(f"Enter a {field} of 1 to {maximum} characters.")
        with ticket_lock(self.store.path, key):
            with closing(sqlite3.connect(self.store.path)) as db:
                replay = self._retry_replay(db, event_id, digest)
                if replay is not None:
                    return replay
                _, previous = self._base(db, payload["mode"], payload["ticket_id"])
                self._check_attempt(payload, previous)
                old_attempt = previous.get("attempt", 1)
                history = self._events(db, key)
                self._check_revision(payload, history, old_attempt)
                current, _ = inbox.status(previous, history)
                if not reply and not processing_failed(previous):
                    raise ValueError(
                        "Only a model or order-service failure can be retried."
                    )
            ticket = dict(previous["ticket"])
            messages = list(
                previous.get("messages")
                or [{"text": ticket["message"], "at": previous["created_at"]}]
            )
            if reply:
                messages.append(
                    {"text": note.strip(), "at": datetime.now(timezone.utc).isoformat()}
                )
                ticket["message"] = "\n".join(m["text"] for m in messages)
                if len(ticket["message"]) > 4000:
                    raise ValueError(
                        "The thread exceeds 4,000 characters. Keep this case with the team."
                    )
            result = process_ticket(ticket, previous["mode"], **options)
            result["messages"] = messages
            if (
                reply
                and result["draft"]
                and current["state"] == "needs_review"
                and (previous["draft"] or previous.get("issue") == "On hold")
            ):
                result.update(
                    draft=None,
                    route="human_review",
                    issue_name="On hold",
                    issue="On hold",
                    reason="The previous draft was put on hold. Check the new reply before proceeding.",
                )
                result["trace"] = [
                    step
                    for step in result["trace"]
                    if step["step"] not in ("Route request", "Save outcome")
                ]
                result["trace"].append(
                    {"step": "Keep on hold", "detail": result["reason"]}
                )
            result["attempt"] = old_attempt + 1
            now = datetime.now(timezone.utc).isoformat()
            event = {
                "event_id": event_id,
                "ticket_id": previous["ticket_id"],
                "mode": previous["mode"],
                "kind": kind,
                "from_attempt": old_attempt,
                "attempt": result["attempt"],
                "created_at": now,
                "detail": (
                    "Customer replied. The previous decision is no longer current."
                    if reply
                    else note.strip()
                ),
            }
            with closing(sqlite3.connect(self.store.path, timeout=30)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                replay = self._retry_replay(db, event_id, digest)
                if replay is not None:
                    return replay
                _, current = self._base(db, payload["mode"], payload["ticket_id"])
                if current != previous:
                    raise TicketConflict(
                        "Processing changed elsewhere. Refresh this case."
                    )
                self._check_revision(payload, self._events(db, key), old_attempt)
                db.execute(
                    "INSERT OR IGNORE INTO run_attempts VALUES (?,?,?)",
                    (key, old_attempt, json.dumps(dict(previous, attempt=old_attempt))),
                )
                db.execute(
                    "INSERT INTO run_attempts VALUES (?,?,?)",
                    (key, result["attempt"], json.dumps(result)),
                )
                db.execute(
                    "UPDATE runs SET result=?,created_at=? WHERE run_key=?",
                    (json.dumps(result), result["created_at"], key),
                )
                db.execute(
                    "INSERT INTO ops_events VALUES (?,?,?,?,?)",
                    (event_id, key, digest, json.dumps(event), now),
                )
                inbox.index_run(db, key, result)
            return dict(result, replayed=False)

    def review(self, payload):
        return self._record(payload, "review")

    def dispatch(self, payload):
        return self._record(payload, "dispatch")


def is_thanks(text):
    line = fold(text).strip(" \n.!¡,🙏👍")
    return bool(
        re.fullmatch(
            r"(?:(?:ok(?:ay)?|great|perfect|vale|perfecto|genial)[!,.\s]+)?"
            r"(?:(?:thank you|thanks|thx)(?: so much| a lot| very much| for (?:the|your) help)?|"
            r"(?:muchas |mil )?gracias(?: por (?:tu|la|su) ayuda)?)",
            line,
        )
    )

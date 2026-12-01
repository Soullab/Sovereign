#!/usr/bin/env python3
"""Scratch witnesses for suspected model gaps. Each prints HOLDS/VIOLATED with evidence."""
import dataclasses, importlib.util, pathlib, sys

P = pathlib.Path(__file__).resolve().parent / "prototype" / "crash_safe_witness_model.py"
spec = importlib.util.spec_from_file_location("m", P)
m = importlib.util.module_from_spec(spec); sys.modules["m"] = m; spec.loader.exec_module(m)


def new():
    w = m.CrashSafeWitnessModel()
    return w, w.credential()


def f1_sibling_fork():
    """Counter binds a NUMBER, not an event: restoring a sibling event's pending intent
    after a different event advanced the counter finalizes the wrong event."""
    w, c = new()
    e1, e1b = w.event("e1"), w.event("e1b")
    s0 = w.snapshot_ledger()
    w.advance(e1b, c, crash_at="after_prepare")          # sibling prepared, never advanced
    sib = w.snapshot_ledger()
    w.restore_ledger(s0)
    r1 = w.advance(e1, c)                                 # the real event commits at gen 1
    w.restore_ledger(sib)                                 # stale ledger with sibling pending
    outcome = w.recover()
    r1b = w.read_ack("e1b") if w.ledger.committed_event_id == "e1b" else None
    heads = {r1["body"]["headSha256"]}
    if r1b: heads.add(r1b["body"]["headSha256"])
    forked = r1b is not None and r1b["body"]["generation"] == r1["body"]["generation"] and len(heads) == 2
    return not forked, f"recover={outcome}; tpm={w.tpm_counter}; gen1 heads signed={len(heads)}; both receipts verify=" \
        f"{bool(r1b) and w.verify_receipt(r1) and w.verify_receipt(r1b)}"


def f2_ledger_head_not_cross_checked():
    """recover() never compares ledger.head_sha256 with the signed receipt it claims to follow."""
    w, c = new()
    e = w.event("e1"); w.advance(e, c)
    w.ledger.head_sha256 = "e" * 64                      # silent corruption/tamper at rest
    outcome = w.recover()
    return outcome == "HOLD", f"recover={outcome}; head now differs from signed receipt: " \
        f"{w.ledger.head_sha256 != w.ledger.signed_receipt['body']['headSha256']}"


def f3_resume_advances_tpm_before_validating_pending():
    """advance() resuming a pending intent skips the integrity checks recover() applies;
    the irreversible counter moves BEFORE the refusal."""
    w, c = new()
    e = w.event("e1"); w.advance(e, c, crash_at="after_prepare")
    w.ledger.generation = 7                               # inconsistent ledger under a pending intent
    try:
        w.advance(e, c)
        refused = False
    except m.Refusal as x:
        refused = True
    return w.tpm_counter == 0, f"refused={refused}; tpm_counter after refused advance={w.tpm_counter}; hold={w.hold_reason}"


def f4_earlier_event_ack_not_recoverable():
    """Only the latest commit has a durable receipt. After process loss, an earlier event's
    lost acknowledgement cannot be re-read or idempotently retried."""
    w, c = new()
    e1 = w.event("e1"); w.advance(e1, c)
    e2 = w.event("e2"); w.advance(e2, c)
    w._ack_cache.clear()                                  # process loss
    try:
        w.read_ack("e1"); got = True
    except m.Refusal:
        got = False
    try:
        w.advance(e1, c); retry = "accepted"
    except m.Refusal as x:
        retry = str(x)
    return got, f"read_ack(e1) after process loss={got}; retry e1 -> {retry}"


def f5_acks_survive_only_because_cache_is_never_cleared():
    """Packet test 'crash after commit loses ack not commit' reads through _ack_cache, which
    would not survive a real crash. With the cache cleared the claim still holds for the latest event."""
    w, c = new()
    e = w.event("e1"); w.advance(e, c, crash_at="after_ledger_commit"); w._ack_cache.clear()
    try:
        ok = w.verify_receipt(w.read_ack("e1"))
    except m.Refusal:
        ok = False
    return ok, f"latest-event ack readable from durable ledger alone={ok}"


for fn in (f1_sibling_fork, f2_ledger_head_not_cross_checked,
           f3_resume_advances_tpm_before_validating_pending,
           f4_earlier_event_ack_not_recoverable,
           f5_acks_survive_only_because_cache_is_never_cleared):
    holds, detail = fn()
    print(("HOLDS    " if holds else "VIOLATED"), fn.__name__)
    print("         ", detail)

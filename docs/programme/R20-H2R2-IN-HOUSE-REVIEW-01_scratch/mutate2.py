#!/usr/bin/env python3
"""Mutation run: weaken one guard at a time; the suite must notice. Scratch only."""
import pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent
SRC = (ROOT / "prototype" / "crash_safe_witness_model.py").read_text()
TESTS = sys.argv[1:] or ["tests/test_crash_safe_witness_model.py"]

M = [
 ("N1 receipt-omits-tpm-counter", [('            "tpmCounter": self.tpm_counter,\n', '')]),
 ("N2 receipt-mac-excludes-head", [('hmac.new(self._receipt_key, canonical(body), hashlib.sha256).hexdigest()\n        return {"body"', 'hmac.new(self._receipt_key, canonical({k: v for k, v in body.items() if k != "headSha256"}), hashlib.sha256).hexdigest()\n        return {"body"'),
   ('                canonical(body),\n                hashlib.sha256,', '                canonical({k: v for k, v in body.items() if k != "headSha256"}),\n                hashlib.sha256,')]),
 ("N3 credential-checked-after-duplicate-path", [
   ('        self._verify_credential(credential, now)\n        if self.hold_reason is not None:', '        if self.hold_reason is not None:'),
   ('        if self.ledger.pending is not None:\n            pending = self.ledger.pending\n            if pending.event.event_id', '        self._verify_credential(credential, now)\n        if self.ledger.pending is not None:\n            pending = self.ledger.pending\n            if pending.event.event_id')]),
 ("N4 prepare-writes-intent-before-event-verify", [
   ('            self._verify_event(event)\n            if self.tpm_counter != self.ledger.generation:\n                raise Refusal("PREPARE_REQUIRES_LEDGER_TPM_EQUAL")\n            self.ledger.pending = PendingIntent(\n                event=copy.deepcopy(event),\n                event_digest=event.digest,\n                phase="PREPARED",\n            )',
    '            self.ledger.pending = PendingIntent(\n                event=copy.deepcopy(event),\n                event_digest=event.digest,\n                phase="PREPARED",\n            )\n            self._verify_event(event)\n            if self.tpm_counter != self.ledger.generation:\n                raise Refusal("PREPARE_REQUIRES_LEDGER_TPM_EQUAL")')]),
 ("N5 finalize-leaves-pending-set", [('        self.ledger.pending = None\n        self._ack_cache', '        self._ack_cache')]),
 ("N6 hold-not-checked-in-advance-pending-path", [('        if self.hold_reason is not None:\n            raise Refusal(f"WITNESS_HELD:{self.hold_reason}")\n\n        # Exact', '        # Exact')]),
 ("N7 duplicate-returns-without-matching-event-digest-binding", [('        if self.ledger.committed_event_id == event.event_id:', '        if self.ledger.committed_event_id is not None and self.ledger.committed_event_digest == event.digest:')]),
]

def run(src):
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        (t / "prototype").mkdir(); (t / "tests").mkdir()
        (t / "prototype" / "crash_safe_witness_model.py").write_text(src)
        for rel in TESTS:
            shutil.copy(ROOT / rel, t / rel)
        rc = 0
        for rel in TESTS:
            rc |= subprocess.run([sys.executable, "-I", str(t / rel)], capture_output=True).returncode
        return rc

assert run(SRC) == 0, "baseline must pass"
survived = []
for name, pairs in M:
    src = SRC; ok = True
    for old, new in pairs:
        if src.count(old) != 1:
            print(f"SKIP {name}: pattern count {src.count(old)}"); ok = False; break
        src = src.replace(old, new)
    if not ok: continue
    killed = run(src) != 0
    print(("KILLED  " if killed else "SURVIVED"), name)
    if not killed: survived.append(name)
print(f"\n{len(M)-len(survived)}/{len(M)} killed; survivors: {survived}")

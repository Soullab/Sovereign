#!/usr/bin/env python3
"""Mutation run: weaken one guard at a time; the suite must notice. Scratch only."""
import pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent
SRC = (ROOT / "prototype" / "crash_safe_witness_model.py").read_text()
TESTS = sys.argv[1:] or ["tests/test_crash_safe_witness_model.py"]

M = [
 ("credential-expiry-boundary", "if credential.expires_at <= now:", "if credential.expires_at < now:"),
 ("credential-role", 'if credential.role != "witness-service":', "if False:"),
 ("credential-device", "if credential.device_id != DEVICE_ID:", "if False:"),
 ("credential-key", "if credential.service_key_id != SERVICE_KEY_ID:", "if False:"),
 ("credential-source-tree", " or credential.source_tree != SOURCE_TREE:", ":"),
 ("credential-config", "if credential.configuration_sha256 != CONFIGURATION_SHA256:", "if False:"),
 ("event-protocol", 'if event.protocol != "soullab.r20.h2b.advance-event.v1":', "if False:"),
 ("event-domain", 'if event.domain != "cabin.offline.v1":', "if False:"),
 ("event-source", "if event.source_commit != SOURCE_COMMIT or event.source_tree != SOURCE_TREE:", "if False:"),
 ("event-config", "if event.configuration_sha256 != CONFIGURATION_SHA256:", "if False:"),
 ("event-from-generation", "if event.from_generation != self.ledger.generation:", "if False:"),
 ("event-monotonic", "if event.to_generation != event.from_generation + 1:", "if False:"),
 ("event-predecessor", "if event.predecessor_head_sha256 != self.ledger.head_sha256:", "if False:"),
 ("event-digest-format", 'if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):', "if False:"),
 ("hold-gate-in-advance", 'if self.hold_reason is not None:\n            raise Refusal(f"WITNESS_HELD', 'if False:\n            raise Refusal(f"WITNESS_HELD'),
 ("duplicate-conflict", "if self.ledger.committed_event_digest != event.digest:", "if False:"),
 ("duplicate-receipt-verify", '            if not receipt or not self.verify_receipt(receipt):\n                raise Refusal("COMMITTED_RECEIPT_UNAVAILABLE")', '            if not receipt:\n                raise Refusal("COMMITTED_RECEIPT_UNAVAILABLE")'),
 ("ack-receipt-verify", '\n        if not receipt or not self.verify_receipt(receipt):\n            raise Refusal("ACK_UNAVAILABLE")', '\n        if not receipt:\n            raise Refusal("ACK_UNAVAILABLE")'),
 ("different-pending", "if pending.event.event_id != event.event_id or pending.event_digest != event.digest:", "if False:"),
 ("prepare-needs-equal", "if self.tpm_counter != self.ledger.generation:", "if False:"),
 ("tpm-increment-once", "if self.tpm_counter == pending.event.from_generation:", "if True:"),
 ("tpm-unexpected-advance", "elif self.tpm_counter != pending.event.to_generation:", "elif False:"),
 ("finalize-tpm-check", "if self.tpm_counter != event.to_generation:", "if False:"),
 ("finalize-ledger-check", "if self.ledger.generation != event.from_generation:", "if False:"),
 ("recover-no-intent-mismatch", '            self.hold_reason = "TPM_LEDGER_MISMATCH_WITHOUT_INTENT"\n            return "HOLD"', '            return "CURRENT"'),
 ("recover-digest-check", "            pending.event_digest != event.digest\n            or event.from_generation", "            False\n            or event.from_generation"),
 ("recover-from-gen-check", "            or event.from_generation != self.ledger.generation\n", "            or False\n"),
 ("recover-monotonic-check", "            or event.to_generation != event.from_generation + 1\n", "            or False\n"),
 ("recover-predecessor-check", "            or event.predecessor_head_sha256 != self.ledger.head_sha256\n", "            or False\n"),
 ("recover-prefix-hold", '        self.hold_reason = "TPM_COUNTER_OUTSIDE_PENDING_PREFIX"\n        return "HOLD"', '        return "HOLD"'),
 ("recover-hold-sticky", '        if self.hold_reason is not None:\n            return "HOLD"', '        if False:\n            return "HOLD"'),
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
for name, old, new in M:
    n = SRC.count(old)
    if n != 1:
        print(f"SKIP {name}: pattern count {n}"); continue
    killed = run(SRC.replace(old, new)) != 0
    print(("KILLED  " if killed else "SURVIVED"), name)
    if not killed: survived.append(name)
print(f"\n{len(M)-len(survived)}/{len(M)} killed; survivors: {survived}")

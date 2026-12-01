#!/usr/bin/env python3
"""Adversarial LAW tests (scratch). Each must PASS on the packet model and
should kill a named surviving mutant. Findings (expected to fail) live in findings.py."""
from __future__ import annotations
import dataclasses, importlib.util, pathlib, sys, unittest

MODEL_PATH = pathlib.Path(__file__).resolve().parents[1] / "prototype" / "crash_safe_witness_model.py"
spec = importlib.util.spec_from_file_location("h2r2_model", MODEL_PATH)
model = importlib.util.module_from_spec(spec); sys.modules[spec.name] = model
spec.loader.exec_module(model)
R = model.Refusal


class Laws(unittest.TestCase):
    def new(self):
        w = model.CrashSafeWitnessModel()
        return w, w.credential(), w.event("event-1")

    def refused(self, code, fn):
        with self.assertRaisesRegex(R, code):
            fn()

    # --- credential boundaries
    def test_expiry_boundary_exact(self):
        w, c, e = self.new()
        self.refused("CREDENTIAL_EXPIRED", lambda: w.advance(e, dataclasses.replace(c, expires_at=100), now=100))
        self.assertIsNotNone(w.advance(e, dataclasses.replace(c, expires_at=101), now=100))

    def test_credential_source_tree(self):
        w, c, e = self.new()
        self.refused("SOURCE_NOT_ADMITTED", lambda: w.advance(e, dataclasses.replace(c, source_tree="0" * 40)))

    # --- event validity, each field alone
    def test_event_fields_each_refused(self):
        for field, value, code in [
            ("protocol", "other.v1", "EVENT_PROTOCOL_INVALID"),
            ("domain", "other.domain", "EVENT_DOMAIN_INVALID"),
            ("source_commit", "f" * 40, "EVENT_SOURCE_INVALID"),
            ("source_tree", "f" * 40, "EVENT_SOURCE_INVALID"),
            ("configuration_sha256", "f" * 64, "EVENT_CONFIGURATION_INVALID"),
            ("scope_ref_digest", "z" * 64, "EVENT_DIGEST_INVALID"),
            ("proposed_head_sha256", "ab" * 10, "EVENT_DIGEST_INVALID"),
        ]:
            with self.subTest(field=field):
                w, c, e = self.new()
                self.refused(code, lambda: w.advance(dataclasses.replace(e, **{field: value}), c))
                self.assertIsNone(w.ledger.pending)
                self.assertEqual(w.tpm_counter, 0)

    def test_event_from_generation_mismatch_with_valid_predecessor(self):
        w, c, e = self.new()
        bad = dataclasses.replace(e, from_generation=5, to_generation=6)
        self.refused("EVENT_FROM_GENERATION_MISMATCH", lambda: w.advance(bad, c))
        self.assertIsNone(w.ledger.pending)

    # --- receipt custody
    def test_duplicate_refuses_unverifiable_stored_receipt(self):
        w, c, e = self.new()
        w.advance(e, c)
        w._ack_cache.clear()
        w.ledger.signed_receipt["body"]["headSha256"] = "f" * 64
        self.refused("COMMITTED_RECEIPT_UNAVAILABLE", lambda: w.advance(e, c))

    def test_read_ack_refuses_unverifiable_stored_receipt(self):
        w, c, e = self.new()
        w.advance(e, c)
        w._ack_cache.clear()
        w.ledger.signed_receipt["body"]["headSha256"] = "f" * 64
        self.refused("ACK_UNAVAILABLE", lambda: w.read_ack(e.event_id))

    def test_ack_survives_process_loss_for_latest_event(self):
        w, c, e = self.new()
        self.assertIsNone(w.advance(e, c, crash_at="after_ledger_commit"))
        w._ack_cache.clear()  # volatile state lost with the process
        self.assertTrue(w.verify_receipt(w.read_ack(e.event_id)))

    # --- TPM ordering
    def test_prepare_refused_when_tpm_ahead_of_ledger(self):
        w, c, e = self.new()
        w.tpm_counter = 1
        self.refused("PREPARE_REQUIRES_LEDGER_TPM_EQUAL", lambda: w.advance(e, c))
        self.assertIsNone(w.ledger.pending)
        self.assertEqual(w.ledger.generation, 0)

    def test_retry_after_tpm_increment_does_not_double_increment(self):
        w, c, e = self.new()
        self.assertIsNone(w.advance(e, c, crash_at="after_tpm_increment"))
        r = w.advance(e, c)  # retried through advance, not recover
        self.assertTrue(w.verify_receipt(r))
        self.assertEqual(w.tpm_counter, 1)
        self.assertEqual(w.ledger.generation, 1)

    def test_resume_with_unexpected_counter_refused(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_prepare")
        w.tpm_counter = 5
        self.refused("TPM_COUNTER_UNEXPECTED_DURING_ADVANCE", lambda: w.advance(e, c))
        self.assertEqual(w.tpm_counter, 5)

    def test_finalize_refuses_ledger_not_at_pending_predecessor(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_prepare")
        w.ledger.generation = 7
        self.refused("LEDGER_NOT_AT_PENDING_PREDECESSOR", lambda: w.advance(e, c))

    # --- recovery rejects coherently-forged pending intents (digest recomputed)
    def _forge(self, **changes):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_prepare")
        forged = dataclasses.replace(w.ledger.pending.event, **changes)
        w.ledger.pending.event = forged
        w.ledger.pending.event_digest = forged.digest
        return w

    def test_recover_rejects_forged_from_generation(self):
        w = self._forge(from_generation=5, to_generation=6)
        self.assertEqual(w.recover(), "HOLD")
        self.assertEqual(w.hold_reason, "PENDING_INTENT_INVALID")

    def test_recover_rejects_forged_nonmonotonic(self):
        w = self._forge(to_generation=2)
        self.assertEqual(w.recover(), "HOLD")
        self.assertEqual(w.hold_reason, "PENDING_INTENT_INVALID")

    def test_recover_rejects_forged_predecessor(self):
        w = self._forge(predecessor_head_sha256="a" * 64)
        self.assertEqual(w.recover(), "HOLD")
        self.assertEqual(w.hold_reason, "PENDING_INTENT_INVALID")

    def test_hold_is_sticky_even_if_the_mismatch_is_later_repaired(self):
        w, c, e = self.new()
        w.tpm_counter = 1
        self.assertEqual(w.recover(), "HOLD")
        w.ledger.generation = 1  # a restore that now "looks" consistent
        self.assertEqual(w.recover(), "HOLD")
        self.refused("WITNESS_HELD", lambda: w.advance(e, c))


if __name__ == "__main__":
    unittest.main(verbosity=1)

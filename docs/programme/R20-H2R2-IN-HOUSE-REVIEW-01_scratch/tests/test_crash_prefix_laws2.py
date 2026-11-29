#!/usr/bin/env python3
"""Crash-prefix LAW tests, set 3 (scratch). Part A must PASS on the packet model.
Part B are executed witnesses of observations (assert the property exists)."""
from __future__ import annotations
import copy, dataclasses, importlib.util, itertools, pathlib, sys, unittest

MODEL_PATH = pathlib.Path(__file__).resolve().parents[1] / "prototype" / "crash_safe_witness_model.py"
spec = importlib.util.spec_from_file_location("h2r2_model3", MODEL_PATH)
model = importlib.util.module_from_spec(spec); sys.modules[spec.name] = model
spec.loader.exec_module(model)
R = model.Refusal


def state(w):
    return (copy.deepcopy(w.ledger), w.tpm_counter, w.hold_reason)


class LawsA(unittest.TestCase):
    def new(self):
        w = model.CrashSafeWitnessModel()
        return w, w.credential(), w.event("event-1")

    # A1 refusal before durable intent is side-effect free, for every refusal path
    def test_refusals_leave_state_unchanged(self):
        w, c, e = self.new()
        bad_creds = [dataclasses.replace(c, role="ordinary"), dataclasses.replace(c, device_id="x"),
                     dataclasses.replace(c, service_key_id="old"), dataclasses.replace(c, source_commit="z"),
                     dataclasses.replace(c, configuration_sha256="0" * 64), dataclasses.replace(c, expires_at=100)]
        bad_events = [dataclasses.replace(e, protocol="p"), dataclasses.replace(e, domain="d"),
                      dataclasses.replace(e, from_generation=5, to_generation=6),
                      dataclasses.replace(e, to_generation=9), dataclasses.replace(e, predecessor_head_sha256="1" * 64),
                      dataclasses.replace(e, proposed_head_sha256="nothex")]
        before = state(w)
        for bc in bad_creds:
            with self.assertRaises(R): w.advance(e, bc, now=100)
        for be in bad_events:
            with self.assertRaises(R): w.advance(be, c, now=100)
        self.assertEqual(before, state(w))

    # A2 any sequence of crash points, retried with the same event, ends with exactly one increment and one receipt
    def test_all_crash_sequences_converge_exactly_once(self):
        points = ["after_prepare", "after_tpm_increment", "after_ledger_commit"]
        for n in range(0, 4):
            for seq in itertools.product(points, repeat=n):
                w, c, e = self.new()
                for p in seq:
                    w.advance(e, c, crash_at=p)
                    self.assertLessEqual(w.tpm_counter, w.ledger.generation + 1)
                    self.assertGreaterEqual(w.tpm_counter, w.ledger.generation)
                r = w.advance(e, c)
                self.assertEqual((w.tpm_counter, w.ledger.generation), (1, 1), seq)
                self.assertEqual(r["body"]["tpmCounter"], 1)
                self.assertTrue(w.verify_receipt(r))

    # A3 a different event cannot take over a pending intent at any crash point
    def test_pending_cannot_be_taken_over(self):
        for p in ("after_prepare", "after_tpm_increment"):
            w, c, e = self.new()
            w.advance(e, c, crash_at=p)
            other = dataclasses.replace(e, proposed_head_sha256="a" * 64)
            before = state(w)
            with self.assertRaisesRegex(R, "DIFFERENT_EVENT_ALREADY_PENDING"): w.advance(other, c)
            self.assertEqual(before, state(w))

    # A4 invalid credentials never finish a pending advance
    def test_bad_credential_cannot_resume_pending(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_tpm_increment")
        before = state(w)
        for bc in (dataclasses.replace(c, device_id="x"), dataclasses.replace(c, service_key_id="old"),
                   dataclasses.replace(c, expires_at=100)):
            with self.assertRaises(R): w.advance(e, bc, now=100)
        self.assertEqual(before, state(w))

    # A5 a committed duplicate with wrong device / old key discloses no receipt
    def test_duplicate_after_commit_requires_valid_credential(self):
        w, c, e = self.new()
        w.advance(e, c)
        for bc in (dataclasses.replace(c, device_id="x"), dataclasses.replace(c, service_key_id="old")):
            with self.assertRaises(R): w.advance(e, bc)

    # A6 every receipt body field is covered by the MAC
    def test_receipt_each_field_tamper_detected(self):
        w, c, e = self.new()
        r = w.advance(e, c)
        self.assertTrue(w.verify_receipt(r))
        for k, v in r["body"].items():
            t = copy.deepcopy(r)
            t["body"][k] = (v + 1) if isinstance(v, int) else (str(v)[:-1] + ("0" if str(v)[-1] != "0" else "1"))
            self.assertFalse(w.verify_receipt(t), k)

    # A7 receipt binds the head and the counter to the committed ledger
    def test_receipt_matches_ledger_and_counter(self):
        w, c, e = self.new()
        r = w.advance(e, c)
        self.assertEqual(r["body"]["headSha256"], w.ledger.head_sha256)
        self.assertEqual(r["body"]["generation"], w.ledger.generation)
        self.assertEqual(r["body"]["tpmCounter"], w.tpm_counter)
        self.assertEqual(r["body"]["eventDigest"], w.ledger.committed_event_digest)

    # A8 stale ledger (restored to before the advance) cannot be advanced again, and cannot mint a second receipt
    def test_stale_restore_after_commit_blocks_replay(self):
        w, c, e = self.new()
        snap = w.snapshot_ledger()
        w.advance(e, c)
        w.restore_ledger(snap)
        with self.assertRaisesRegex(R, "PREPARE_REQUIRES_LEDGER_TPM_EQUAL"): w.advance(e, c)
        self.assertEqual(w.recover(), "HOLD")
        with self.assertRaises(R): w.advance(w.event("event-2"), c)

    # A9 a restored ledger WITH the original pending intent recovers to the same single receipt
    def test_restore_prepared_snapshot_recovers_exactly_once(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_prepare")
        snap = w.snapshot_ledger()
        w.advance(e, c, crash_at="after_tpm_increment")
        w.restore_ledger(snap)
        self.assertEqual(w.recover(), "FINALIZED_TPM_ADVANCE")
        self.assertEqual((w.tpm_counter, w.ledger.generation), (1, 1))

    # A10 a held witness refuses every advance and recover keeps reporting HOLD without state change
    def test_hold_blocks_everything(self):
        w, c, e = self.new()
        w.hold_reason = "X"
        before = state(w)
        with self.assertRaisesRegex(R, "WITNESS_HELD"): w.advance(e, c)
        self.assertEqual(w.recover(), "HOLD")
        self.assertEqual(before, state(w))

    # A11 expired credential on retry after crash does not move the counter
    def test_expired_retry_does_not_move_counter(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_prepare")
        with self.assertRaisesRegex(R, "CREDENTIAL_EXPIRED"): w.advance(e, dataclasses.replace(c, expires_at=100), now=100)
        self.assertEqual(w.tpm_counter, 0)

    # A12 generation chain: two sequential events produce a contiguous chain with matching predecessor heads
    def test_two_event_chain_is_contiguous(self):
        w, c, e1 = self.new()
        r1 = w.advance(e1, c)
        e2 = w.event("event-2")
        self.assertEqual(e2.predecessor_head_sha256, r1["body"]["headSha256"])
        r2 = w.advance(e2, c)
        self.assertEqual((r1["body"]["generation"], r2["body"]["generation"]), (1, 2))
        self.assertEqual(w.tpm_counter, 2)


class WitnessesB(unittest.TestCase):
    """Executed witnesses of observations. Passing = the stated property is present in the model."""
    def new(self):
        w = model.CrashSafeWitnessModel()
        return w, w.credential(), w.event("event-1")

    def test_B1_recover_signs_without_any_credential(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_tpm_increment")   # pending intent was authorised at prepare time
        called_with_credential = False
        self.assertEqual(w.recover(), "FINALIZED_TPM_ADVANCE")   # no credential parameter exists on recover()
        self.assertFalse(called_with_credential)
        self.assertIsNotNone(w.ledger.signed_receipt)

    def test_B2_ack_cache_survives_ledger_restore(self):
        w, c, e = self.new()
        snap = w.snapshot_ledger()
        w.advance(e, c)
        w.restore_ledger(snap)
        self.assertIsNone(w.ledger.committed_event_id)
        self.assertTrue(w.verify_receipt(w.read_ack("event-1")))   # readable though the ledger no longer shows the event

    def test_B3_verify_receipt_is_not_a_currentness_check(self):
        w, c, e1 = self.new()
        r1 = w.advance(e1, c); w.advance(w.event("event-2"), c)
        self.assertTrue(w.verify_receipt(r1))
        self.assertLess(r1["body"]["generation"], w.ledger.generation)   # no model API says "this receipt is superseded"

    def test_B4_receipt_and_commit_are_one_step_so_after_commit_before_receipt_is_unmodelled(self):
        w, c, e = self.new()
        w.advance(e, c, crash_at="after_ledger_commit")
        self.assertIsNotNone(w.ledger.signed_receipt)   # receipt is stored in the same step as the commit


if __name__ == "__main__":
    unittest.main(verbosity=1)

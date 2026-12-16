#!/usr/bin/env python3
"""WS-PAIRED-RECOVERY-01 (proposal P-C1) — paired Writer Source recovery point.

DRAFT. DEFAULT OFF. Nothing here is scheduled, and the production path refuses
until the founder authorizes a production recipient key (see PROD_RECIPIENT).

What one recovery point is
  * database part: ONE read-only statement (one MVCC snapshot) exporting
    manuscript_source_arrivals and writer_source_landing_intents, plus a
    soullab.writer.source-recovery-manifest.v1 manifest of every
    ARRIVAL_RECORDED object (lib/recovery/writerSourceRecoveryAuthority.ts).
  * vault part: ONLY the vault objects that snapshot references, streamed from
    manuscript-sources/ and checked against the recorded ciphertext SHA-256
    and size. Any skew (object absent, changed, linked, duplicated) refuses
    and publishes nothing.
  * pairing.json: hashes and counts only. No names, no member ids. It also
    lists sha256(artifact_ref) per object so the generations holding a Work
    can be found after Delete Work without decrypting anything.
  Both parts are encrypted in the pipe to one OpenPGP recipient and published
  together by one directory rename. Plaintext never touches disk.

Recovery needs BOTH this capture's private key AND the Writer Source KMS key
and AWS credential: vault objects stay app-encrypted, and their wrapped data
keys live in the database part.

Governance (#1791 WS-BACKUP-ERASURE-01): a recovery point keeps a deleted Work
recoverable until the generation that holds it is destroyed. This tool does
not resolve that; `affected` only finds the generations a deletion touches.

Subcommands
  capture --preflight   production checks only; writes nothing
  capture --execute     production capture; refuses unless authorized
  capture --fixture     fictional fixture under /tmp/wsrp-fixture-* only
  verify DIR            decrypt (private key required) and verify a point
  affected --ref REF DIR...   list points that contain an artifact ref
Output never includes file names, artifact refs, member ids or content.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import secrets
import subprocess
import sys
import tarfile
from datetime import datetime, timezone

PROTOCOL = "soullab.writer.paired-recovery-point.v1"
MANIFEST_PROTOCOL = "soullab.writer.source-recovery-manifest.v1"
NAMESPACE = "manuscript-sources"
REF_RE = re.compile(
    r"^manuscript-sources/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]source[.]enc$"
)
HEX40 = re.compile(r"^[0-9a-f]{40}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
FPR_RE = re.compile(r"^[0-9A-F]{40}$")

# Production recipient: authorized by the founder 2026-12-05 ET, in session
# ("Back it up now"), together with a bounded, disclosed #1791 retention window.
# Changing it is a reviewed source change, never an environment variable.
PROD_RECIPIENT = "7ADD6F1AB22516325DEFA11DCF168AFB05582362"
LEGACY_REFUSED_RECIPIENTS = {"CF8F15836A03DC444E521B600A8285A96F374F2D"}
PROD_VAULT_VOLUME = "maia-sovereign_vault_data"
PROD_APP_CONTAINER = "maia-sovereign"
PROD_PG_CONTAINER = "maia-postgres"
PROD_NAS_SOURCE = "//192.168.4.42/soullab-backups"
PROD_NAS_ROOT = "/mnt/ds225"
PROD_DEST = "/mnt/ds225/maia-encrypted-release-backups/writer-source-paired"
PG_USER = "soullab"
PG_DB = "maia_consciousness"
FIXTURE_PREFIXES = ("/tmp/wsrp-fixture-", "/private/tmp/wsrp-fixture-")
FIXTURE_CONTAINER_PREFIX = "wsrp-fixture-"

SNAPSHOT_SQL = r"""
SELECT json_build_object(
  'snapshotAt', to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'arrivals', COALESCE((SELECT json_agg(row_to_json(a) ORDER BY a.id) FROM manuscript_source_arrivals a), '[]'::json),
  'landingIntents', COALESCE((SELECT json_agg(row_to_json(l) ORDER BY l.id) FROM writer_source_landing_intents l), '[]'::json),
  'objects', COALESCE((
    SELECT json_agg(json_build_object(
      'storageClass', 'writer-source-encrypted-v1',
      'memberId', l.member_id,
      'manuscriptId', a.manuscript_id,
      'arrivalId', a.id,
      'landingIntentId', l.id,
      'artifactRef', l.artifact_ref,
      'originalSha256', l.original_sha256,
      'originalBytes', l.original_bytes,
      'ciphertextSha256', l.ciphertext_sha256,
      'ciphertextBytes', l.ciphertext_bytes,
      'keyId', l.key_id) ORDER BY l.artifact_ref)
      FROM writer_source_landing_intents l
      JOIN manuscript_source_arrivals a ON a.id = l.arrival_id
     WHERE l.state = 'ARRIVAL_RECORDED'
       AND a.member_id = l.member_id
       AND a.artifact_ref = l.artifact_ref
       AND a.artifact_hash = l.original_sha256
       AND a.artifact_size = l.original_bytes), '[]'::json),
  'recordedWithoutArrival', (
    SELECT count(*) FROM writer_source_landing_intents l
     WHERE l.state = 'ARRIVAL_RECORDED' AND NOT EXISTS (
       SELECT 1 FROM manuscript_source_arrivals a
        WHERE a.id = l.arrival_id AND a.member_id = l.member_id
          AND a.artifact_ref = l.artifact_ref
          AND a.artifact_hash = l.original_sha256
          AND a.artifact_size = l.original_bytes)),
  -- Pre-encryption ("legacy") arrivals: a plain stored file, no landing intent,
  -- integrity bound by the arrival's own artifact_hash and artifact_size.
  'legacyObjects', COALESCE((
    SELECT json_agg(json_build_object(
      'storageClass', 'writer-source-legacy-arrival',
      'memberId', a.member_id,
      'manuscriptId', a.manuscript_id,
      'arrivalId', a.id,
      'artifactRef', a.artifact_ref,
      'sha256', a.artifact_hash,
      'bytes', a.artifact_size) ORDER BY a.artifact_ref)
      FROM manuscript_source_arrivals a
     WHERE a.artifact_ref LIKE 'manuscript-sources/%'
       AND a.artifact_ref !~ '[.]source[.]enc$'
       AND NOT EXISTS (SELECT 1 FROM writer_source_landing_intents l WHERE l.arrival_id = a.id)), '[]'::json),
  'vaultArrivalsWithoutRecordedIntent', (
    SELECT count(*) FROM manuscript_source_arrivals a
     WHERE a.artifact_ref LIKE 'manuscript-sources/%'
       AND NOT EXISTS (
         SELECT 1 FROM writer_source_landing_intents l
          WHERE l.arrival_id = a.id AND l.state = 'ARRIVAL_RECORDED')
       AND NOT (a.artifact_ref !~ '[.]source[.]enc$' AND NOT EXISTS (
         SELECT 1 FROM writer_source_landing_intents l WHERE l.arrival_id = a.id)))
)
"""
LEGACY_REF_RE = re.compile(r"^manuscript-sources/[A-Za-z0-9][A-Za-z0-9._-]{0,200}$")


class Refused(Exception):
    pass


def refuse(code: str) -> None:
    raise Refused(code)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def stable_json(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def run(cmd: list[str], *, input_bytes: bytes | None = None, env: dict | None = None) -> bytes:
    proc = subprocess.run(cmd, input=input_bytes, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    if proc.returncode != 0:
        refuse(f"COMMAND_FAILED:{os.path.basename(cmd[0])}:{cmd[1] if len(cmd) > 1 else ''}")
    return proc.stdout


# ── configuration ───────────────────────────────────────────────────────────

def fixture_config() -> dict:
    root = os.environ.get("WSRP_FIXTURE_ROOT", "")
    if not root or os.path.islink(root) or not os.path.isdir(root):
        refuse("FIXTURE_ROOT_MISSING")
    root = os.path.realpath(root)
    if not root.startswith(FIXTURE_PREFIXES):
        refuse("FIXTURE_ROOT_NOT_BOUNDED")
    container = os.environ.get("WSRP_FIXTURE_PG_CONTAINER", "")
    if not container.startswith(FIXTURE_CONTAINER_PREFIX) or not re.fullmatch(r"[a-zA-Z0-9_.-]+", container):
        refuse("FIXTURE_CONTAINER_NOT_BOUNDED")
    vault = os.path.join(root, "vault")
    dest = os.path.join(root, "out")
    for path in (vault, dest):
        if os.path.islink(path) or not os.path.isdir(path):
            refuse("FIXTURE_PATH_MISSING")
    return {
        "mode": "fixture",
        "pg_container": container,
        "vault_dir": vault,
        "dest": dest,
        "recipient": os.environ.get("WSRP_FIXTURE_RECIPIENT", "").upper(),
        "after_snapshot": os.environ.get("WSRP_FIXTURE_AFTER_SNAPSHOT_CMD", ""),
    }


def findmnt_source(path: str) -> str:
    try:
        out = subprocess.run(["findmnt", "-n", "-T", path, "-t", "cifs", "-o", "SOURCE"],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False).stdout
    except FileNotFoundError:
        return ""
    lines = out.decode().strip().splitlines()
    return lines[-1].strip() if lines else ""


def production_config() -> dict:
    mounts = run(["docker", "inspect", PROD_APP_CONTAINER, "--format",
                  '{{range .Mounts}}{{if eq .Destination "/app/data/vault"}}{{.Type}}:{{.Name}}{{end}}{{end}}'])
    if mounts.decode().strip() != f"volume:{PROD_VAULT_VOLUME}":
        refuse("VAULT_VOLUME_NOT_VERIFIED")
    run(["docker", "inspect", PROD_PG_CONTAINER, "--format", "{{.Name}}"])
    if findmnt_source(PROD_NAS_ROOT) != PROD_NAS_SOURCE:
        refuse("NAS_MOUNT_NOT_VERIFIED")
    return {
        "mode": "production",
        "pg_container": PROD_PG_CONTAINER,
        "vault_volume": PROD_VAULT_VOLUME,
        "dest": PROD_DEST,
        "recipient": PROD_RECIPIENT,
        "after_snapshot": "",
    }


def check_recipient(fpr: str) -> None:
    if not FPR_RE.fullmatch(fpr):
        refuse("RECIPIENT_NOT_AUTHORIZED")
    if fpr in LEGACY_REFUSED_RECIPIENTS:
        refuse("LEGACY_RECIPIENT_REFUSED")
    run(["gpg", "--batch", "--list-keys", fpr])


def check_execute_approvals() -> None:
    # Declarations, not cryptographic authority; governance still needs
    # independent, externally evidenced approvals before an operator acts.
    for name in ("WSRP_CLASS_A_RELEASE_REF", "WSRP_ERASURE_RULING_REF",
                 "WSRP_KMS_CUSTODY_REF", "WSRP_NAS_ACL_REF"):
        if not os.environ.get(name):
            refuse(f"APPROVAL_MISSING:{name}")
    if os.environ.get("WSRP_EXECUTE_CONFIRMATION") != "CAPTURE_PAIRED_WRITER_SOURCE_RECOVERY_POINT":
        refuse("EXECUTE_CONFIRMATION_MISSING")


def source_identity() -> tuple[str, str]:
    here = os.path.dirname(os.path.abspath(__file__))
    commit = os.environ.get("WSRP_SOURCE_COMMIT") or subprocess.run(
        ["git", "-C", here, "rev-parse", "HEAD"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode().strip()
    tree = os.environ.get("WSRP_SOURCE_TREE") or subprocess.run(
        ["git", "-C", here, "rev-parse", "HEAD^{tree}"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode().strip()
    if not HEX40.fullmatch(commit) or not HEX40.fullmatch(tree):
        refuse("SOURCE_IDENTITY_UNKNOWN")
    return commit, tree


# ── capture ─────────────────────────────────────────────────────────────────

def read_snapshot(cfg: dict) -> tuple[bytes, dict]:
    raw = run(["docker", "exec", "-i", "-e", "PGOPTIONS=-c default_transaction_read_only=on",
               cfg["pg_container"], "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1",
               "-U", PG_USER, "-d", PG_DB, "-f", "-"], input_bytes=SNAPSHOT_SQL.encode())
    raw = raw.strip()
    try:
        snap = json.loads(raw)
    except ValueError:
        refuse("SNAPSHOT_UNREADABLE")
    if snap["recordedWithoutArrival"] != 0:
        refuse("DB_RECORDED_INTENT_WITHOUT_MATCHING_ARRIVAL")
    if snap["vaultArrivalsWithoutRecordedIntent"] != 0:
        refuse("DB_VAULT_ARRIVAL_WITHOUT_RECORDED_INTENT")
    seen = set()
    for obj in snap["objects"]:
        ref = obj["artifactRef"]
        if not REF_RE.fullmatch(ref) or ref in seen:
            refuse("DB_OBJECT_REF_INVALID")
        if not HEX64.fullmatch(obj["ciphertextSha256"] or "") or not isinstance(obj["ciphertextBytes"], int) \
                or obj["ciphertextBytes"] <= 0:
            refuse("DB_OBJECT_CIPHERTEXT_METADATA_INVALID")
        seen.add(ref)
    for obj in snap["legacyObjects"]:
        ref = obj["artifactRef"]
        if not LEGACY_REF_RE.fullmatch(ref) or ".." in ref or ref in seen:
            refuse("DB_LEGACY_REF_INVALID")
        if not HEX64.fullmatch(obj["sha256"] or "") or not isinstance(obj["bytes"], int) or obj["bytes"] <= 0:
            refuse("DB_LEGACY_METADATA_INVALID")
        seen.add(ref)
    return raw, snap


def expected_entries(snap: dict) -> dict:
    expected = {o["artifactRef"]: (o["ciphertextSha256"], o["ciphertextBytes"]) for o in snap["objects"]}
    expected.update({o["artifactRef"]: (o["sha256"], o["bytes"]) for o in snap["legacyObjects"]})
    return expected


def vault_stream(cfg: dict) -> subprocess.Popen:
    env = None
    if cfg["mode"] == "fixture":
        cmd = ["tar", "-cf", "-", "-C", cfg["vault_dir"], NAMESPACE]
        env = dict(os.environ, COPYFILE_DISABLE="1")  # macOS tar: no AppleDouble entries
    else:
        # Read-only, unprivileged, no network; only the Source namespace.
        cmd = ["docker", "run", "--rm", "--network", "none", "--read-only",
               "--user", "1000:1000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
               "--pids-limit", "80", "--cpus=2", "--memory=512m",
               "--mount", f"type=volume,source={cfg['vault_volume']},target=/source,readonly",
               "--entrypoint", "tar", "node:22-slim",
               "--format=posix", "--sort=name", "--numeric-owner", "--one-file-system",
               "-C", "/source", "-cf", "-", NAMESPACE]
    return subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env)


def gpg_encrypt_to(path: str, recipient: str) -> subprocess.Popen:
    return subprocess.Popen(
        ["gpg", "--batch", "--yes", "--quiet", "--trust-model", "always", "--cipher-algo", "AES256",
         "--compress-algo", "none", "--recipient", recipient, "--encrypt", "--output", path],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)


class HashingWriter(io.RawIOBase):
    def __init__(self, sink):
        self.sink = sink
        self.digest = hashlib.sha256()
        self.size = 0

    def writable(self):
        return True

    def write(self, b):
        self.digest.update(b)
        self.size += len(b)
        self.sink.write(b)
        return len(b)


def stream_paired_vault(cfg: dict, expected: dict, out_path: str) -> tuple[str, int]:
    """Copy exactly the referenced objects; refuse on any skew."""
    src = vault_stream(cfg)
    gpg = gpg_encrypt_to(out_path, cfg["recipient"])
    sink = HashingWriter(gpg.stdin)
    found: set[str] = set()
    try:
        with tarfile.open(fileobj=src.stdout, mode="r|") as tin, \
                tarfile.open(fileobj=sink, mode="w|", format=tarfile.PAX_FORMAT) as tout:
            for member in tin:
                name = member.name[2:] if member.name.startswith("./") else member.name
                if name in (NAMESPACE, NAMESPACE + "/") and member.isdir():
                    continue
                if not name.startswith(NAMESPACE + "/"):
                    refuse("VAULT_STREAM_ESCAPED_NAMESPACE")
                if member.islnk() or member.issym():
                    refuse("VAULT_LINK_REFUSED")
                if not member.isfile():
                    refuse("VAULT_NON_REGULAR_ENTRY")
                if name not in expected:
                    continue  # not referenced by the snapshot: never captured
                if name in found:
                    refuse("VAULT_DUPLICATE_ENTRY")
                want_sha, want_bytes = expected[name]
                if member.size != want_bytes:
                    refuse("VAULT_OBJECT_SIZE_MISMATCH")
                data = tin.extractfile(member).read()
                if len(data) != want_bytes or sha256(data) != want_sha:
                    refuse("VAULT_OBJECT_HASH_MISMATCH")
                info = tarfile.TarInfo(name)
                info.size = len(data)
                info.mode = 0o600
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                tout.addfile(info, io.BytesIO(data))
                found.add(name)
        if src.wait() != 0:
            refuse("VAULT_STREAM_FAILED")
        if found != set(expected):
            refuse("VAULT_OBJECT_ABSENT")
    except Refused:
        src.kill()
        gpg.kill()
        raise
    except tarfile.TarError:
        src.kill()
        gpg.kill()
        refuse("VAULT_STREAM_UNREADABLE")
    gpg.stdin.close()
    if gpg.wait() != 0:
        refuse("VAULT_ENCRYPT_FAILED")
    return sink.digest.hexdigest(), sink.size


def fsync_path(path: str, directory: bool = False) -> None:
    fd = os.open(path, os.O_RDONLY | (os.O_DIRECTORY if directory else 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def capture(mode: str) -> int:
    if mode == "--fixture":
        cfg = fixture_config()
    elif mode in ("--preflight", "--execute"):
        # Refuse before touching anything while no production recipient is authorized.
        check_recipient(PROD_RECIPIENT)
        cfg = production_config()
    else:
        refuse("USAGE")
    check_recipient(cfg["recipient"])
    commit, tree = source_identity()
    if mode == "--preflight":
        print("PREFLIGHT_PASS: vault volume, database container, NAS mount and recipient verified")
        print("RECOVERY_STATUS: not proven by preflight; nothing read, copied or encrypted")
        return 0
    if mode == "--execute":
        check_execute_approvals()
        os.makedirs(cfg["dest"], mode=0o700, exist_ok=True)
        if os.path.islink(cfg["dest"]) or findmnt_source(cfg["dest"]) != PROD_NAS_SOURCE:
            refuse("DESTINATION_ESCAPED_NAS")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    final = os.path.join(cfg["dest"], f"wsrp-{stamp}-{secrets.token_hex(6)}")
    pending = os.path.join(cfg["dest"], "." + os.path.basename(final) + ".pending")
    if os.path.exists(final) or os.path.exists(pending):
        refuse("DESTINATION_EXISTS")
    os.mkdir(pending, 0o700)
    try:
        db_raw, snap = read_snapshot(cfg)
        objects = snap["objects"]
        legacy = snap["legacyObjects"]
        expected = expected_entries(snap)
        if cfg["after_snapshot"]:
            # Fixture-only hook to inject skew between the two halves.
            subprocess.run(cfg["after_snapshot"], shell=True, check=True)
        vault_path = os.path.join(pending, "vault.tar.gpg")
        vault_sha, vault_bytes = stream_paired_vault(cfg, expected, vault_path)

        manifest = {
            "protocol": MANIFEST_PROTOCOL,
            "sourceCommit": commit,
            "sourceTree": tree,
            "databaseGenerationSha256": sha256(db_raw),
            "vaultGenerationSha256": vault_sha,
            "createdAt": snap["snapshotAt"],
            "objects": objects,
        }
        db_part = stable_json({"database": snap, "recoveryManifest": manifest}).encode()
        db_path = os.path.join(pending, "database.json.gpg")
        gpg = gpg_encrypt_to(db_path, cfg["recipient"])
        gpg.stdin.write(db_part)
        gpg.stdin.close()
        if gpg.wait() != 0:
            refuse("DATABASE_ENCRYPT_FAILED")

        pairing = {
            "protocol": PROTOCOL,
            "createdAt": snap["snapshotAt"],
            "recipientFingerprint": cfg["recipient"],
            "sourceCommit": commit,
            "objectCount": len(objects),
            "objectCiphertextBytesTotal": sum(o["ciphertextBytes"] for o in objects),
            "legacyObjectCount": len(legacy),
            "legacyObjectBytesTotal": sum(o["bytes"] for o in legacy),
            "objectRefSha256": sorted(sha256(o["artifactRef"].encode()) for o in objects + legacy),
            "recoveryManifestSha256": sha256(stable_json(manifest).encode()),
            "databasePart": {"plaintextSha256": sha256(db_part), "plaintextBytes": len(db_part),
                             "generationSha256": manifest["databaseGenerationSha256"],
                             "ciphertextSha256": file_sha256(db_path)},
            "vaultPart": {"plaintextSha256": vault_sha, "plaintextBytes": vault_bytes,
                          "ciphertextSha256": file_sha256(vault_path)},
            "recoveryRequires": ["this recovery point's OpenPGP private key",
                                 "the Writer Source KMS key and its AWS credential (encrypted objects)",
                                 "legacy objects are plain files inside this point: the private key alone opens them"],
        }
        pairing_path = os.path.join(pending, "pairing.json")
        with open(pairing_path, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(pairing, indent=2, sort_keys=True) + "\n")
        for name in ("vault.tar.gpg", "database.json.gpg", "pairing.json"):
            os.chmod(os.path.join(pending, name), 0o600)
            fsync_path(os.path.join(pending, name))
        fsync_path(pending, directory=True)
        if os.path.exists(final):
            refuse("DESTINATION_EXISTS")
        os.rename(pending, final)
        fsync_path(cfg["dest"], directory=True)
    except BaseException:
        if os.path.isdir(pending):
            for name in os.listdir(pending):
                os.unlink(os.path.join(pending, name))
            os.rmdir(pending)
        raise
    print(f"RECOVERY_POINT_PUBLISHED: objects={pairing['objectCount']} "
          f"object_bytes={pairing['objectCiphertextBytesTotal']} "
          f"legacy={pairing['legacyObjectCount']} legacy_bytes={pairing['legacyObjectBytesTotal']} "
          f"manifest_sha256={pairing['recoveryManifestSha256']}")
    print("RESTORE_NOT_YET_PROVEN_BY_THIS_ACT: run verify on a cold host, then a staged restore")
    return 0


# ── verify ──────────────────────────────────────────────────────────────────

def gpg_decrypt(path: str) -> bytes:
    return run(["gpg", "--batch", "--quiet", "--decrypt", path])


def verify(point: str) -> int:
    with open(os.path.join(point, "pairing.json"), encoding="utf-8") as fh:
        pairing = json.load(fh)
    if pairing.get("protocol") != PROTOCOL:
        refuse("PAIRING_PROTOCOL_INVALID")
    db_path = os.path.join(point, "database.json.gpg")
    vault_path = os.path.join(point, "vault.tar.gpg")
    if file_sha256(db_path) != pairing["databasePart"]["ciphertextSha256"]:
        refuse("DATABASE_CIPHERTEXT_CHANGED")
    if file_sha256(vault_path) != pairing["vaultPart"]["ciphertextSha256"]:
        refuse("VAULT_CIPHERTEXT_CHANGED")
    db_part = gpg_decrypt(db_path)
    vault_tar = gpg_decrypt(vault_path)
    if sha256(db_part) != pairing["databasePart"]["plaintextSha256"]:
        refuse("DATABASE_PLAINTEXT_MISMATCH")
    if sha256(vault_tar) != pairing["vaultPart"]["plaintextSha256"]:
        refuse("VAULT_PLAINTEXT_MISMATCH")
    doc = json.loads(db_part)
    manifest, snap = doc["recoveryManifest"], doc["database"]
    if manifest.get("protocol") != MANIFEST_PROTOCOL:
        refuse("MANIFEST_PROTOCOL_INVALID")
    if sha256(stable_json(manifest).encode()) != pairing["recoveryManifestSha256"]:
        refuse("MANIFEST_MISMATCH")
    if manifest["vaultGenerationSha256"] != sha256(vault_tar):
        refuse("VAULT_GENERATION_MISMATCH")
    if manifest["databaseGenerationSha256"] != pairing["databasePart"]["generationSha256"]:
        refuse("DATABASE_GENERATION_MISMATCH")
    if manifest["objects"] != snap["objects"]:
        refuse("MANIFEST_SNAPSHOT_DIVERGE")
    intents = {row["id"]: row for row in snap["landingIntents"]}
    arrivals = {row["id"]: row for row in snap["arrivals"]}
    entries = {}
    with tarfile.open(fileobj=io.BytesIO(vault_tar), mode="r:") as tin:
        for member in tin:
            if not member.isfile() or member.name in entries:
                refuse("VAULT_ENTRY_INVALID")
            entries[member.name] = tin.extractfile(member).read()
    legacy = snap["legacyObjects"]
    if set(entries) != {o["artifactRef"] for o in manifest["objects"] + legacy}:
        refuse("VAULT_SET_MISMATCH")
    bound_arrivals = {row["arrival_id"] for row in snap["landingIntents"] if row.get("arrival_id")}
    for obj in legacy:
        data, arrival = entries[obj["artifactRef"]], arrivals.get(obj["arrivalId"])
        if (not arrival or arrival["artifact_ref"] != obj["artifactRef"] or arrival["artifact_hash"] != obj["sha256"]
                or obj["arrivalId"] in bound_arrivals
                or len(data) != obj["bytes"] or sha256(data) != obj["sha256"]):
            refuse("LEGACY_OBJECT_PAIRING_MISMATCH")
    if len(legacy) != pairing["legacyObjectCount"]:
        refuse("LEGACY_COUNT_MISMATCH")
    for obj in manifest["objects"]:
        data = entries[obj["artifactRef"]]
        intent, arrival = intents.get(obj["landingIntentId"]), arrivals.get(obj["arrivalId"])
        if (not intent or not arrival or intent["state"] != "ARRIVAL_RECORDED"
                or intent["arrival_id"] != arrival["id"] or not intent.get("wrapped_dek")
                or intent["artifact_ref"] != obj["artifactRef"]
                or intent["ciphertext_sha256"] != obj["ciphertextSha256"]
                or len(data) != obj["ciphertextBytes"] or sha256(data) != obj["ciphertextSha256"]):
            refuse("OBJECT_PAIRING_MISMATCH")
    if len(manifest["objects"]) != pairing["objectCount"]:
        refuse("OBJECT_COUNT_MISMATCH")
    print(f"VERIFY_PASS: objects={len(manifest['objects'])} legacy={len(legacy)} paired with database snapshot; "
          f"ciphertext and plaintext hashes agree")
    print("NOT_PROVEN_HERE: decryption of objects through the Writer Source KMS key; staged restore")
    return 0


def affected(args: list[str]) -> int:
    if len(args) < 3 or args[0] != "--ref" or not REF_RE.fullmatch(args[1]):
        refuse("USAGE")
    digest = sha256(args[1].encode())
    hits = 0
    for point in args[2:]:
        with open(os.path.join(point, "pairing.json"), encoding="utf-8") as fh:
            if digest in json.load(fh).get("objectRefSha256", []):
                hits += 1
                print(f"CONTAINS: {os.path.basename(os.path.normpath(point))}")
    print(f"AFFECTED_RECOVERY_POINTS: {hits}")
    return 0


def main(argv: list[str]) -> int:
    os.umask(0o077)
    try:
        if len(argv) >= 2 and argv[0] == "capture":
            return capture(argv[1])
        if len(argv) == 2 and argv[0] == "verify":
            return verify(argv[1])
        if argv and argv[0] == "affected":
            return affected(argv[1:])
        refuse("USAGE")
    except Refused as exc:
        print(f"REFUSED: {exc}", file=sys.stderr)
        return 2
    except (OSError, ValueError, KeyError, TypeError):
        print("REFUSED: RECOVERY_POINT_UNREADABLE", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

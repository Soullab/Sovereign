#!/usr/bin/env bash
# WS-PAIRED-RECOVERY-01 — fictional witness for writer-source-paired-recovery.py.
#
# FICTIONAL DATA ONLY. A throwaway PostgreSQL container with no network, the
# two real table definitions from database/migrations, fictional rows, random
# fictional "ciphertext" files and a throwaway OpenPGP key, all under one
# /tmp/wsrp-fixture-* root that is deleted on exit. No production host, vault,
# database, NAS, KMS key or member data is touched.
#
# Not witnessed here: decryption of objects through the real Writer Source KMS
# key (fixture objects are random bytes), a staged restore, production.
#
# Run: bash scripts/ops/test-writer-source-paired-recovery.sh
set -Eeuo pipefail
umask 077

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
TOOL="$HERE/writer-source-paired-recovery.py"
IMAGE="${WSRP_FIXTURE_PG_IMAGE:-pgvector/pgvector:pg16}"
PG="wsrp-fixture-pg-$$"
ROOT="$(mktemp -d /tmp/wsrp-fixture-XXXXXX)"
PASS=0
FAILED=0

cleanup(){
  docker rm -f "$PG" >/dev/null 2>&1 || true
  gpgconf --homedir "$ROOT/gpg-pub" --kill gpg-agent >/dev/null 2>&1 || true
  gpgconf --homedir "$ROOT/gpg-keygen" --kill gpg-agent >/dev/null 2>&1 || true
  gpgconf --homedir "$ROOT/gpg-cold" --kill gpg-agent >/dev/null 2>&1 || true
  rm -rf -- "$ROOT"
}
trap cleanup EXIT

ok(){ PASS=$((PASS+1)); printf 'PASS  %s\n' "$1"; }
bad(){ FAILED=$((FAILED+1)); printf 'FAIL  %s\n' "$1"; }
expect_refused(){ # name code cmd...
  local name="$1" code="$2"; shift 2
  local err; err="$("$@" 2>&1 >/dev/null)" && { bad "$name (did not refuse)"; return; }
  case "$err" in *"REFUSED: $code"*) ok "$name → $code" ;; *) bad "$name (got: $err)" ;; esac
}
published(){ find "$ROOT/out" -mindepth 1 -maxdepth 1 -name 'wsrp-*' | wc -l | tr -d ' '; }
leftovers(){ find "$ROOT/out" -mindepth 1 -maxdepth 1 -name '.*' | wc -l | tr -d ' '; }
psql_fx(){ docker exec -i "$PG" psql -X -q -At -v ON_ERROR_STOP=1 -U soullab -d maia_consciousness "$@"; }

mkdir -p "$ROOT/vault/manuscript-sources" "$ROOT/out"
chmod 700 "$ROOT/vault" "$ROOT/vault/manuscript-sources" "$ROOT/out"

# ── throwaway database: real table definitions, stub parents, fictional rows ──
docker run -d --name "$PG" --network none \
  -e POSTGRES_USER=soullab -e POSTGRES_DB=maia_consciousness \
  -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null
for _ in $(seq 1 60); do
  docker exec "$PG" pg_isready -U soullab -d maia_consciousness >/dev/null 2>&1 && break
  sleep 1
done
sleep 2
extract_table(){ awk -v t="$1" '$0 ~ "^CREATE TABLE IF NOT EXISTS "t" \\(" {on=1} on {print} on && /^\);/ {exit}' "$2"; }
{
  echo 'CREATE TABLE members (id uuid PRIMARY KEY);'
  echo 'CREATE TABLE member_manuscripts (id uuid PRIMARY KEY);'
  extract_table manuscript_source_arrivals "$REPO/database/migrations/20260824000001_manuscript_source_custody.sql"
  extract_table writer_source_landing_intents "$REPO/database/migrations/20261026000001_writer_source_encrypted_landing.sql"
} | psql_fx >/dev/null

python3 - "$ROOT/vault/manuscript-sources" <<'PY' | psql_fx >/dev/null
import hashlib, os, secrets, sys, uuid
ns = sys.argv[1]
def h(b): return hashlib.sha256(b).hexdigest()
print("BEGIN;")
for i in range(1, 4):
    member, manuscript, arrival, intent, ref = (uuid.uuid4() for _ in range(5))
    cipher = secrets.token_bytes(4096 + i)          # fictional ciphertext
    with open(os.path.join(ns, f"{ref}.source.enc"), "wb") as fh: fh.write(cipher)
    original = f"FICTIONAL-WITNESS-TEXT-{i}".encode()
    art = f"manuscript-sources/{ref}.source.enc"
    print(f"INSERT INTO members VALUES ('{member}'); INSERT INTO member_manuscripts VALUES ('{manuscript}');")
    print(f"""INSERT INTO manuscript_source_arrivals (id, member_id, manuscript_id, source_kind, artifact_ref,
      artifact_hash, artifact_size, original_filename, mime_type, source_text, source_text_hash,
      extraction_method, extractor_version) VALUES ('{arrival}','{member}','{manuscript}','artifact_extraction',
      '{art}','{h(original)}',{len(original)},'fictional-{i}.docx','application/octet-stream',
      'FICTIONAL-WITNESS-TEXT-{i}','{h(original)}','fixture','fixture');""")
    print(f"""INSERT INTO writer_source_landing_intents (id, member_id, artifact_ref, original_sha256, original_bytes,
      original_format, state, write_epoch, lease_token, lease_expires_at, verified_at, encryption_version,
      encryption_algorithm, key_provider, key_wrap_algorithm, key_id, cipher_iv, cipher_tag, wrapped_dek,
      ciphertext_sha256, ciphertext_bytes, arrival_id) VALUES ('{intent}','{member}','{art}','{h(original)}',
      {len(original)},'docx','ARRIVAL_RECORDED',1,'{uuid.uuid4()}',now(),now(),1,'aes-256-gcm','aws-kms',
      'aws-kms-generate-data-key-v1','arn:fictional:kms:key/fixture','iv','tag','fictional-wrapped-dek',
      '{h(cipher)}',{len(cipher)},'{arrival}');""")
# a landing still in flight (no bytes) and an unreferenced partial file
pending_member = uuid.uuid4()
print(f"INSERT INTO members VALUES ('{pending_member}');")
print(f"""INSERT INTO writer_source_landing_intents (id, member_id, artifact_ref, original_sha256, original_bytes,
  original_format) VALUES ('{uuid.uuid4()}','{pending_member}','manuscript-sources/{uuid.uuid4()}.source.enc',
  '{'0'*64}',10,'text');""")
with open(os.path.join(ns, f"{uuid.uuid4()}.source.enc.pending"), "wb") as fh: fh.write(b"partial")
# a pre-encryption ("legacy") arrival: plain stored file, no landing intent
lm, la = uuid.uuid4(), uuid.uuid4()
legacy = b"FICTIONAL-WITNESS-TEXT-legacy plain file"
lref = f"manuscript-sources/mt{secrets.token_hex(4)}-{secrets.token_hex(8)}.docx"
with open(os.path.join(ns, lref.split("/", 1)[1]), "wb") as fh: fh.write(legacy)
with open(os.path.join(os.path.dirname(ns), "..", "legacy.ref"), "w") as fh: fh.write(lref)
print(f"INSERT INTO members VALUES ('{lm}');")
print(f"""INSERT INTO manuscript_source_arrivals (id, member_id, source_kind, artifact_ref, artifact_hash, artifact_size,
  original_filename, source_text, source_text_hash, extraction_method, extractor_version) VALUES ('{la}','{lm}',
  'artifact_extraction','{lref}','{h(legacy)}',{len(legacy)},'fictional-legacy.docx','FICTIONAL-WITNESS-TEXT-legacy',
  '{h(legacy)}','fixture','fixture');""")
# an orphan plain file nothing references (never captured)
with open(os.path.join(ns, f"mt{secrets.token_hex(4)}-orphan.pdf"), "wb") as fh: fh.write(b"FICTIONAL-WITNESS-TEXT-orphan")
print("COMMIT;")
PY

# ── throwaway keys: capture host holds only the public key ───────────────────
mkdir -m 700 "$ROOT/gpg-keygen" "$ROOT/gpg-pub" "$ROOT/gpg-cold"
GNUPGHOME="$ROOT/gpg-keygen" gpg --batch --quiet --pinentry-mode loopback --passphrase '' \
  --quick-gen-key 'WSRP fictional fixture <fixture@witness.invalid>' ed25519 sign,cert never 2>/dev/null
FPR="$(GNUPGHOME="$ROOT/gpg-keygen" gpg --batch --with-colons --list-keys | awk -F: '/^fpr/ {print $10; exit}')"
GNUPGHOME="$ROOT/gpg-keygen" gpg --batch --quiet --pinentry-mode loopback --passphrase '' \
  --quick-add-key "$FPR" cv25519 encr never 2>/dev/null
GNUPGHOME="$ROOT/gpg-keygen" gpg --batch --export "$FPR" | GNUPGHOME="$ROOT/gpg-pub" gpg --batch --quiet --import 2>/dev/null
GNUPGHOME="$ROOT/gpg-keygen" gpg --batch --pinentry-mode loopback --passphrase '' --export-secret-keys "$FPR" \
  | GNUPGHOME="$ROOT/gpg-cold" gpg --batch --quiet --pinentry-mode loopback --passphrase '' --import 2>/dev/null
gpgconf --homedir "$ROOT/gpg-keygen" --kill gpg-agent >/dev/null 2>&1 || true
rm -rf -- "$ROOT/gpg-keygen"

capture(){ env GNUPGHOME="$ROOT/gpg-pub" WSRP_FIXTURE_ROOT="$ROOT" WSRP_FIXTURE_PG_CONTAINER="$PG" \
  WSRP_FIXTURE_RECIPIENT="$FPR" WSRP_FIXTURE_AFTER_SNAPSHOT_CMD="${AFTER:-}" \
  python3 -I "$TOOL" capture --fixture; }
verify_cold(){ GNUPGHOME="$ROOT/gpg-cold" python3 -I "$TOOL" verify "$1"; }
first_obj(){ find "$ROOT/vault/manuscript-sources" -name '*.source.enc' | sort | head -1; }

# ── 1. paired capture passes and verifies on a cold key home ─────────────────
if out="$(capture 2>&1)"; then
  case "$out" in *"RECOVERY_POINT_PUBLISHED: objects=3 "*"legacy=1 "*) ok "paired capture published (3 encrypted + 1 legacy; pending landing, partial and orphan files excluded)" ;; *) bad "capture output: $out" ;; esac
else bad "paired capture: $out"; fi
POINT="$(find "$ROOT/out" -mindepth 1 -maxdepth 1 -name 'wsrp-*' | head -1)"
[ -n "$POINT" ] || { printf '\nno recovery point published; stopping\n%s passed · %s failed\n' "$PASS" "$((FAILED+1))"; exit 1; }
[ "$(leftovers)" = 0 ] && ok "no pending directory left behind" || bad "pending directory left behind"
if v="$(verify_cold "$POINT" 2>&1)"; then
  case "$v" in *"VERIFY_PASS: objects=3 legacy=1"*) ok "cold-key verify: ciphertext, plaintext and pairing agree" ;; *) bad "verify: $v" ;; esac
else bad "verify: $v"; fi
if grep -rqa 'FICTIONAL-WITNESS-TEXT\|fictional-1.docx\|manuscript-sources/' "$ROOT/out"; then
  bad "plaintext text, file name or ref visible at rest"
else ok "no source text, file name or artifact ref readable at rest"; fi
expect_refused "capture key home cannot decrypt" "COMMAND_FAILED:gpg" \
  env GNUPGHOME="$ROOT/gpg-pub" python3 -I "$TOOL" verify "$POINT"

# ── 2. skew between the two halves refuses and publishes nothing ─────────────
before="$(published)"
victim="$(first_obj)"; cp -p "$victim" "$ROOT/saved.enc"
AFTER="rm -f '$victim'" expect_refused "object deleted after DB snapshot" VAULT_OBJECT_ABSENT capture
cp -p "$ROOT/saved.enc" "$victim"
AFTER="printf x >> '$victim'" expect_refused "object changed after DB snapshot" VAULT_OBJECT_SIZE_MISMATCH capture
cp -p "$ROOT/saved.enc" "$victim"
AFTER="python3 -c \"import sys;p=sys.argv[1];b=bytearray(open(p,'rb').read());b[0]^=1;open(p,'wb').write(b)\" '$victim'" \
  expect_refused "object bytes flipped after DB snapshot" VAULT_OBJECT_HASH_MISMATCH capture
cp -p "$ROOT/saved.enc" "$victim"
lvictim="$ROOT/vault/$(cat "$ROOT/legacy.ref")"; cp -p "$lvictim" "$ROOT/saved-legacy"
AFTER="rm -f '$lvictim'" expect_refused "legacy file deleted after DB snapshot" VAULT_OBJECT_ABSENT capture
cp -p "$ROOT/saved-legacy" "$lvictim"
AFTER="printf x >> '$lvictim'" expect_refused "legacy file changed after DB snapshot" VAULT_OBJECT_SIZE_MISMATCH capture
cp -p "$ROOT/saved-legacy" "$lvictim"
ln "$victim" "$ROOT/vault/manuscript-sources/zz-hardlink.source.enc"
expect_refused "hard link inside the vault namespace" VAULT_LINK_REFUSED capture
rm -f "$ROOT/vault/manuscript-sources/zz-hardlink.source.enc"
psql_fx -c "UPDATE manuscript_source_arrivals SET artifact_size = artifact_size + 1 WHERE id = (SELECT arrival_id FROM writer_source_landing_intents WHERE arrival_id IS NOT NULL ORDER BY id LIMIT 1)" >/dev/null
expect_refused "database rows disagree with each other" DB_RECORDED_INTENT_WITHOUT_MATCHING_ARRIVAL capture
psql_fx -c "UPDATE manuscript_source_arrivals SET artifact_size = artifact_size - 1 WHERE id = (SELECT arrival_id FROM writer_source_landing_intents WHERE arrival_id IS NOT NULL ORDER BY id LIMIT 1)" >/dev/null
[ "$(published)" = "$before" ] && [ "$(leftovers)" = 0 ] && ok "refusals published nothing and left nothing" || bad "refusal left output"

# ── 3. tampering is detected on verify ───────────────────────────────────────
cp -Rp "$POINT" "$ROOT/tampered"
python3 -c "import sys;p=sys.argv[1];b=bytearray(open(p,'rb').read());b[-40]^=1;open(p,'wb').write(b)" "$ROOT/tampered/vault.tar.gpg"
expect_refused "tampered vault part" VAULT_CIPHERTEXT_CHANGED verify_cold "$ROOT/tampered"
rm -rf -- "$ROOT/tampered"

# ── 4. Delete Work after capture: the deleted Work stays recoverable ────────
ref="manuscript-sources/$(basename "$victim")"
psql_fx -c "DELETE FROM manuscript_source_arrivals WHERE artifact_ref = '$ref'" >/dev/null
rm -f "$victim"
live_rows="$(psql_fx -c "SELECT count(*) FROM writer_source_landing_intents WHERE artifact_ref = '$ref'")"
[ "$live_rows" = 0 ] && ok "Delete Work removed live row, wrapped key and vault object" || bad "live delete incomplete"
a="$(python3 -I "$TOOL" affected --ref "$ref" "$POINT" 2>&1)"
case "$a" in *"AFFECTED_RECOVERY_POINTS: 1"*) ok "affected: the deletion is found in 1 recovery point without decrypting" ;; *) bad "affected: $a" ;; esac
held="$(GNUPGHOME="$ROOT/gpg-cold" gpg --batch --quiet --decrypt "$POINT/vault.tar.gpg" 2>/dev/null | tar -tf - | grep -c "$(basename "$victim")" || true)"
held_key="$(GNUPGHOME="$ROOT/gpg-cold" gpg --batch --quiet --decrypt "$POINT/database.json.gpg" 2>/dev/null \
  | python3 -I -c "import json,sys;d=json.load(sys.stdin)['database'];r=sys.argv[1];print(sum(1 for l in d['landingIntents'] if l['artifact_ref']==r and l['wrapped_dek']))" "$ref")"
[ "$held" = 1 ] && [ "$held_key" = 1 ] && ok "RECORDED GAP (#1791): deleted Work's object and wrapped key remain in the recovery point until it is destroyed" \
  || bad "expected the deleted object ($held) and wrapped key ($held_key) to remain in the recovery point"
if out="$(capture 2>&1)"; then
  case "$out" in *"objects=2 "*) ok "next capture after deletion holds 2 objects" ;; *) bad "post-delete capture: $out" ;; esac
else bad "post-delete capture: $out"; fi

# ── 5. production path refuses on this machine; fixture is bounded ──────────
expect_refused "production execute refuses without the recipient key, before any docker call" COMMAND_FAILED:gpg \
  env GNUPGHOME="$ROOT/gpg-pub" WSRP_EXECUTE_CONFIRMATION=CAPTURE_PAIRED_WRITER_SOURCE_RECOVERY_POINT python3 -I "$TOOL" capture --execute
expect_refused "fixture root outside /tmp/wsrp-fixture-*" FIXTURE_ROOT_NOT_BOUNDED \
  env WSRP_FIXTURE_ROOT="$REPO/scripts" WSRP_FIXTURE_PG_CONTAINER="$PG" python3 -I "$TOOL" capture --fixture
expect_refused "fixture pointed at the production database container" FIXTURE_CONTAINER_NOT_BOUNDED \
  env WSRP_FIXTURE_ROOT="$ROOT" WSRP_FIXTURE_PG_CONTAINER=maia-postgres python3 -I "$TOOL" capture --fixture
expect_refused "legacy recipient" LEGACY_RECIPIENT_REFUSED \
  env WSRP_FIXTURE_ROOT="$ROOT" WSRP_FIXTURE_PG_CONTAINER="$PG" WSRP_FIXTURE_RECIPIENT=CF8F15836A03DC444E521B600A8285A96F374F2D python3 -I "$TOOL" capture --fixture
grep -q '^PROD_RECIPIENT = "7ADD6F1AB22516325DEFA11DCF168AFB05582362"$' "$TOOL" && ok "production recipient is the founder-authorized key" || bad "unexpected production recipient"

printf '\n%s passed · %s failed\n' "$PASS" "$FAILED"
[ "$FAILED" = 0 ]

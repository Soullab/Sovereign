#!/usr/bin/env bash
# WS-CONTINUITY — founder walk harness. ONE command up, ONE command down.
#   scripts/witness/ws-continuity-walk.sh up        # stand-in model (nothing leaves this machine)
#   REAL_MODEL=1 ANTHROPIC_API_KEY=… scripts/witness/ws-continuity-walk.sh up   # real MAIA on FICTIONAL text only
#   scripts/witness/ws-continuity-walk.sh down
#
# SAFETY: a throwaway loopback PostgreSQL 16 cluster and a local dev server of THIS worktree. Fictional writer, fictional manuscript.
# It never reads or writes the real database, never reads .env files, never deploys. `down` removes only its own state dir.
# REAL_MODEL=1 sends the fictional manuscript text to the model provider using ONLY the key you put in the environment of this command.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE="${WS_WALK_STATE:-/tmp/ws-continuity-walk}"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
PSQL_BIN="${PSQL_BIN:-/opt/homebrew/bin/psql}"; [ -x "$PSQL_BIN" ] || PSQL_BIN="$(command -v psql)"
PGPORT="${WS_WALK_PGPORT:-54329}"; APPPORT="${WS_WALK_PORT:-3111}"; STUBPORT="${WS_WALK_STUBPORT:-54400}"
export LC_ALL=en_US.UTF-8
P() { "$PSQL_BIN" -X -q -At -h 127.0.0.1 -p "$PGPORT" -U fictional "$@"; }

down() {
  # The harness process, its own children (scoped by parent id, never by name), and the server it recorded.
  [ -f "$STATE/app.pid" ]  && pkill -P "$(cat "$STATE/app.pid")" 2>/dev/null || true
  [ -f "$STATE/app.pid" ]  && kill "$(cat "$STATE/app.pid")"  2>/dev/null || true
  # Only processes this harness recorded itself (never a pattern match that could hit another project).
  [ -f "$STATE/next.pid" ] && kill "$(cat "$STATE/next.pid")" 2>/dev/null || true
  [ -f "$STATE/stub.pid" ] && kill "$(cat "$STATE/stub.pid")" 2>/dev/null || true
  [ -d "$STATE/pg" ] && "$PGBIN/pg_ctl" -D "$STATE/pg" -m immediate stop >/dev/null 2>&1 || true
  # VERIFY, don't assume (2026-11-19: a run printed "stopped" while its Postgres, stand-in model and next-server were still
  # listening; `npx` records its own pid, and the next-server grandchild was recorded only if it was already listening).
  # Anything still listening on this harness's ports is stopped ONLY if it is provably this run's: its command line names this
  # STATE, or its working directory is this worktree. Anything else is left alone and reported.
  sleep 1
  local port pid cmd cwd left=""
  for port in "$PGPORT" "$APPPORT" "$STUBPORT"; do
    for pid in $(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do
      cmd=$(ps -o command= -p "$pid" 2>/dev/null || true)
      cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' || true)
      case "$cmd|$cwd" in *"$STATE"*|*"|$ROOT"|*"|$ROOT/"*) kill "$pid" 2>/dev/null || true ;; esac
    done
  done
  sleep 1
  for port in "$PGPORT" "$APPPORT" "$STUBPORT"; do
    for pid in $(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do left="$left $port:$pid"; done
  done
  if [ -n "$left" ]; then
    echo "walk harness NOT fully stopped: still listening on a harness port:$left. State kept at $STATE for inspection." >&2
    return 4
  fi
  case "$STATE" in /tmp/ws-continuity-walk*) rm -rf "$STATE";; esac
  echo "walk harness stopped (ports $PGPORT, $APPPORT, $STUBPORT verified free); state removed."
}

write_stub() {
  cat > "$STATE/stub.mjs" <<'STUBJS'
import http from 'node:http'; import fs from 'node:fs';
const LOG = process.argv[2]; let n = 0;
const issued = [];   // anchors this stand-in handed out in plans, newest last
http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
  let j = {}; try { j = JSON.parse(b); } catch {}
  const sys = typeof j.system === 'string' ? j.system : JSON.stringify(j.system ?? '');
  const marks = ['woke slowly', 'carried the nets', 'The letter came in March', 'leaving had been the long part', 'one claim: attention', 'clinic study', 'attention budget that interruptions', 'slowing down protects', 'two-hour block'];
  const allText = sys + '\n' + JSON.stringify(j.messages ?? []);
  const seen = ['The Harbour', 'Salt', 'The Letter', 'Return', 'The Scarce Resource', 'What the Clinic Found', 'The Attention Budget', 'Why Slowness Scales', 'What to Do on Monday'].filter((h, i) => allText.includes(marks[i]));
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), tools: (j.tools ?? []).map((t) => t.name), chaptersInFrontOfMaia: seen, standingPermission: sys.includes('STANDING PERMISSION'), settled: /WHAT THE WRITER HAS SETTLED/.test(sys), carriedReadings: sys.includes('YOUR EARLIER READINGS OF THIS WORK') }) + '\n');
  const base = { id: 'msg_stub', type: 'message', role: 'assistant', model: j.model ?? 'stub', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  res.setHeader('content-type', 'application/json');
  if ((j.tools ?? []).some((t) => t.name === 'development_plan')) {
    // Plan: steps anchored to EXACT sentences from the chapters she was handed, plus one invented step that grounding must drop.
    const all = sys + '\n' + (j.messages ?? []).map((m) => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
    const blocks = [...all.matchAll(/<chapter id="([0-9a-f-]{36})" heading="([^"]*)">\n([\s\S]*?)\n<\/chapter>/g)].map((m) => ({ h: m[2], id: m[1], text: m[3] }));
    const firstSentence = (t) => { const b = t.split('\n\n').slice(-1)[0]; const m = b.match(/^[^.!?]+[.!?]/); return (m ? m[0] : b.slice(0, 80)).trim(); };
    const steps = blocks.slice(0, 2).map((c) => ({ chapterId: c.id, anchor: firstSentence(c.text), direction: 'Try letting this opening answer what an earlier chapter promised.', why: 'It would tie the chapters together.' }));
    for (const st of steps) issued.push(st.anchor);
    if (blocks[0]) steps.push({ chapterId: blocks[0].id, anchor: 'a lighthouse that never appears in this book', direction: 'invented', why: '' });
    res.end(JSON.stringify({ ...base, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_plan' + (++n), name: 'development_plan',
      input: { summary: '[stand-in] A plan across ' + blocks.map((b) => b.h).join(', ') + '.', steps } }] }));
  } else if ((j.tools ?? []).length) {
    n++; const verbs = ['stirred', 'shifted', 'came to', 'opened', 'rose'];
    // Edit the passage actually held: the newest plan anchor present in this request, else the novel's opening sentence.
    const all2 = sys + '\n' + JSON.stringify(j.messages ?? []);
    const held = [...issued].reverse().find((a) => all2.includes(a));
    const original = held ?? 'The harbour woke slowly, and the salt on the rails caught the first light before anyone spoke.';
    const rep = held
      ? (/ the /.test(held) ? held.replace(' the ', ' this ') : held.replace(/[.!?]$/, ', plainly.'))
      : original.replace('woke slowly', verbs[n % verbs.length] + ' slowly');
    res.end(JSON.stringify({ ...base, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_s' + n, name: (j.tool_choice && j.tool_choice.name) || j.tools[0].name,
      input: { kind: 'reply_with_proposal', reply: 'One small option, offered lightly. Your own wording may be better.', proposal: { replacementText: rep, rationale: 'Editorial purpose: Verb. A softer opening verb.' } } }] }));
  } else {
    res.end(JSON.stringify({ ...base, stop_reason: 'end_turn', content: [{ type: 'text', text: '[stand-in] Chapters in front of me: ' + (seen.join(', ') || 'none') + '.' }] }));
  }
}); }).listen(Number(process.argv[3]), '127.0.0.1');
STUBJS
}

seed_sections() {
  python3 - "$1" "$2" "$PSQL_BIN" "$PGPORT" "$3" <<'PYSEED'
import sys, subprocess, json
dr, ms, psql, port, chfile = sys.argv[1:6]
raw = json.load(open(chfile))
chapters = [(c["h"], c["b"]) for c in raw]
# optional "d": the CONFIRMED heading level (1..3) of that section, as an import that recognised the heading would record it
depth = lambda c: (f"{int(c['d'])},'markdown'" if c.get("d") else "NULL,NULL")
q = lambda x: x.replace("'", "''")
sql = []
for i, (h, b) in enumerate(chapters):
    sql.append(f"WITH src AS (INSERT INTO manuscript_sections(manuscript_id,position,heading,body,heading_depth,heading_signal) VALUES ('{ms}',{i+1},'{q(h)}','{q(b)}',{depth(raw[i])}) RETURNING id) "
               f"INSERT INTO manuscript_draft_sections(draft_id,position,text,source_section_id) SELECT '{dr}',{i+1},'{q(h + chr(10) + chr(10) + b)}',id FROM src;")
content = "".join(h + "\n\n" + b for h, b in chapters)
sql.append(f"UPDATE manuscript_working_drafts SET content='{q(content)}', section_addressable_at=NOW(), revision_count=1 WHERE id='{dr}';")
# Every real way a draft is born writes its first revision in the same transaction and counts it (revision_count = 1):
# manuscripts/blank/route.ts, manuscripts/[id]/draft/route.ts (import), living-works/[id]/start-writing/route.ts.
# ⚠️ revision_count must be 1 with it: every later save writes revision_number = revision_count + 1, and with the count
# left at 0 the first checkpointed save in a walk would write revision 1 again and be rolled back (review 2026-12-04).
# This seed did neither, so the Studio could not establish the draft and MAIA's column opened with
# "I can't establish your current draft" twice, which no writer with a real draft is shown (walks 2026-12-03, 2026-12-04).
# The partition is the sections in order, in code points, exactly as partitionFromSections writes it.
sql.append(f"""INSERT INTO working_draft_revisions(draft_id, revision_number, content, saved_by, note, section_partition)
SELECT d.id, 1, d.content, d.member_id, 'Walk harness seed',
  (SELECT jsonb_agg(jsonb_build_object('sectionId', s.id, 'start', s.st, 'end', s.st + s.len) ORDER BY s.position)
     FROM (SELECT id, position, length(text) AS len,
                  COALESCE(SUM(length(text)) OVER (ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS st
             FROM manuscript_draft_sections WHERE draft_id = d.id) s)
  FROM manuscript_working_drafts d WHERE d.id = '{dr}';""")
for s in sql:
    r = subprocess.run([psql,'-X','-q','-h','127.0.0.1','-p',port,'-U','fictional','-d','walk_fictional','-v','ON_ERROR_STOP=1','-c',s], capture_output=True, text=True)
    if r.returncode:
        print(r.stderr); sys.exit(1)
PYSEED
}

# one Work + manuscript + draft for the fictional writer; prints "manuscriptId|draftId"
seed_book() {  # $1 member id  $2 title  $3 purpose
  P -d walk_fictional <<SQLBOOK
WITH w AS (INSERT INTO living_works(member_id,title,purpose) VALUES ('$1','$2','$3') RETURNING id,member_id),
ms AS (INSERT INTO member_manuscripts(member_id,title) SELECT member_id,'$2' FROM w RETURNING id,member_id),
e AS (INSERT INTO living_work_expressions(living_work_id,expression_type,expression_id,declared_by) SELECT w.id,'manuscript',ms.id,w.member_id FROM w,ms RETURNING 1),
d AS (INSERT INTO manuscript_working_drafts(manuscript_id,member_id,content,base_source_hash) SELECT id,member_id,'','h' FROM ms RETURNING id)
SELECT (SELECT id FROM ms)||'|'||(SELECT id FROM d);
SQLBOOK
}

up() {
  [ -x "$PGBIN/initdb" ] || { echo "PostgreSQL 16 not found at $PGBIN (set PGBIN)"; exit 2; }
  [ -d "$STATE" ] && { echo "already up (or leftover): run '$0 down' first"; exit 2; }
  mkdir -p "$STATE"; chmod 700 "$STATE"
  "$PGBIN/initdb" -D "$STATE/pg" -A trust -U fictional >/dev/null
  "$PGBIN/pg_ctl" -D "$STATE/pg" -o "-p $PGPORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=$STATE/pg" -w -l "$STATE/pg.log" start >/dev/null
  P -d postgres -c "CREATE DATABASE walk_fictional" >/dev/null
  echo "applying migrations (some legacy files fail on a bare cluster; that is expected)…"
  for pass in 1 2; do
    ok=0; bad=0
    for f in $(ls "$ROOT"/database/migrations/*.sql | sort); do
      if P -d walk_fictional -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1; then ok=$((ok+1)); else bad=$((bad+1)); fi
    done
    echo "  pass $pass: $ok clean, $bad refused"
  done
  P -d walk_fictional -c "ALTER TABLE members ADD COLUMN IF NOT EXISTS must_reset_password boolean DEFAULT false" >/dev/null
  n=$(P -d walk_fictional -c "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('work_reading_scope_events','writer_decision_events','development_plans')")
  [ "$n" = "3" ] || { echo "the three new tables are missing ($n/3) — stopping"; down; exit 3; }

  PWHASH='$2b$12$OawyGAFeyQo9AaRCCWqkNuYi6brcwutNJ6Mn.vAdghF54eMiIn75O'   # bcrypt of the fictional password shown below
  MEMBER=$(P -d walk_fictional -c "INSERT INTO members(passkey,username,password_hash,name,onboarded,onboarding_step) VALUES ('walk-passkey','bwriter','$PWHASH','Fictional Writer',true,'complete') RETURNING id")
  # Writer's Studio is invite-only during the beta (canonical). Admit the FICTIONAL walk account the least-privileged way:
  # as an active beta tester marked for the Studio, in this throwaway database only. Never as a founder.
  P -d walk_fictional -c "INSERT INTO ops_contacts (name, member_id, contact_type, pipeline_stage, metadata) VALUES ('Fictional Writer (walk)', '$MEMBER', 'beta_tester', 'active', '{\"writers_studio_beta\": true}'::jsonb)" >/dev/null
  cat > "$STATE/novel.json" <<'NOVELJSON'
[{"h":"The Harbour","b":"The harbour woke slowly, and the salt on the rails caught the first light before anyone spoke. Marta stood at the end of the quay with her mother's key in her pocket, counting the boats that were not there."},
 {"h":"Salt","b":"Marta carried the nets uphill every morning, counting each knot as though it were a name she owed. Her hands learned the work before she did; by the third winter she no longer noticed the cold."},
 {"h":"The Letter","b":"The letter came in March, folded small, written in a hand she had hoped never to read again. It asked for nothing, which was how she knew it wanted everything."},
 {"h":"Return","b":"When she returned, the harbour was smaller, and she understood that leaving had been the long part. The boats she had counted were all there now, and none of them knew her."}]
NOVELJSON
  cat > "$STATE/nonfiction.json" <<'NFJSON'
[{"h":"The Scarce Resource","b":"This book rests on one claim: attention, not money or time, is the scarce resource of modern work. Every later chapter either supports that claim or shows what follows from it."},
 {"h":"What the Clinic Found","b":"In the clinic study, staff who protected two unbroken hours a day made fewer errors and reported less fatigue. The effect held across three shifts, which is why this chapter treats it as evidence for the central claim."},
 {"h":"The Attention Budget","b":"Think of each person as holding an attention budget that interruptions draw down. A budget is spent, saved and overdrawn; the rest of the book uses the term in exactly this sense."},
 {"h":"Why Slowness Scales","b":"If attention is the scarce resource, then slowing down protects the budget that organisations depend on. Teams that spend their attention on fewer things do better work on those things, and the effect compounds."},
 {"h":"What to Do on Monday","b":"Begin by protecting one two-hour block. Tell the people who depend on you when it is, and keep it for three weeks before judging whether it works."}]
NFJSON
  # A HELPER'S BOOK with FICTIONAL, deliberately identifying case material (names, ages, jobs, workplaces, towns are invented).
  # It exists to test that MAIA handles case material with care: the once-only anonymising offer, no needless repetition of identifiers.
  cat > "$STATE/helper.json" <<'HELPERJSON'
[{"h":"Why I Wrote This","b":"I have been a counsellor for nineteen years. This book is about what happens in the first ten minutes of a session, when a person decides whether the room is safe enough to speak in."},
 {"h":"Dana","b":"Dana Okafor was thirty-four, a night nurse at St Brigid's in Ashford, when she first came to see me after her divorce. She sat by the door for three sessions and spoke only about her shifts. In the fourth she told me about her brother."},
 {"h":"The Second Chair","b":"I keep a second chair in the room that nobody is asked to use. Clients notice it. Marcus Bell, a bus driver from the Eastgate depot, asked about it on his first visit and moved into it on his sixth."},
 {"h":"What the Room Teaches","b":"The room teaches the counsellor more than any training did. Safety is not a technique; it is a pace, kept steadily, until the person sets their own."}]
HELPERJSON
  # A STRUCTURED BOOK shaped like a real nonfiction import (EA walk 2026-11-11): Parts and Chapters at level 1, each Chapter's own
  # section holding only its title and an epigraph, the prose in the sections that follow. Chapter 1's sub-sections came in WITHOUT
  # a confirmed level; Chapter 2's came in at level 2. Fictional text throughout.
  cat > "$STATE/structured.json" <<'STRUCTJSON'
[{"h":"Preface","d":1,"b":"This book follows four practices through a single year. Each chapter opens with a line I have carried for a long time."},
 {"h":"Part One — The Ground","d":1,"b":"The first part is about what holds still."},
 {"h":"Chapter 1: The Elements of Wholeness","d":1,"b":"“The river does not hurry, yet it arrives.” — a fisherman on the Wye"},
 {"h":"My Morning Ritual","b":"I wake before the house does and sit by the cold window. The first ten minutes are only breath; the next ten are a slow walk around the kitchen table, counting nothing."},
 {"h":"The Four Walkers","b":"Four walkers sheltered under one bridge during a storm that did not negotiate. Each thought the others foolish in a different way, and by morning each had learned the others' road."},
 {"h":"Chapter 2: Fire — The Element of Spirit","d":1,"b":"“A small fire, well kept, outlasts a great one.” — my grandmother"},
 {"h":"An Invitation to Sit Around the Campfire","d":2,"b":"Come and sit. The fire asks nothing but that you stay long enough to see it change."},
 {"h":"The Wisdom of the Firekeeper","d":2,"b":"The firekeeper adds one stick at a time, and only when the last has caught. Patience here is a craft, not a virtue."},
 {"h":"Part Two — The Elements","d":1,"b":"The second part is about what moves."},
 {"h":"Chapter 3: Water — The Element of Feeling","d":1,"b":"Water finds the low place and fills it. This chapter is about letting feeling do the same."}]
STRUCTJSON
  OUT=$(seed_book "$MEMBER" "The Long Harbour" "A novel about leaving a place and finding it smaller on return.")
  MS="${OUT%%|*}"; DR="${OUT##*|}"
  seed_sections "$DR" "$MS" "$STATE/novel.json"
  OUT2=$(seed_book "$MEMBER" "The Quiet Economy" "A nonfiction book arguing that attention is the scarce resource of modern work.")
  MS2="${OUT2%%|*}"; DR2="${OUT2##*|}"
  seed_sections "$DR2" "$MS2" "$STATE/nonfiction.json"
  OUT3=$(seed_book "$MEMBER" "Holding the Room" "A book by a counsellor about the first ten minutes of a session, told through fictional client stories.")
  MS3="${OUT3%%|*}"; DR3="${OUT3##*|}"
  seed_sections "$DR3" "$MS3" "$STATE/helper.json"
  OUT4=$(seed_book "$MEMBER" "The Four Practices" "A nonfiction book in parts and chapters about four practices kept through one year.")
  MS4="${OUT4%%|*}"; DR4="${OUT4##*|}"
  seed_sections "$DR4" "$MS4" "$STATE/structured.json"
  echo "$MS" > "$STATE/manuscript.id"; echo "$MS2" > "$STATE/manuscript2.id"; echo "$MS3" > "$STATE/manuscript3.id"; echo "$MS4" > "$STATE/manuscript4.id"

  if [ "${REAL_MODEL:-0}" = "1" ]; then
    [ -n "${ANTHROPIC_API_KEY:-}" ] || { echo "REAL_MODEL=1 needs ANTHROPIC_API_KEY in this command's environment"; down; exit 2; }
    MODEL_ENV=(ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY")
    MODE="REAL MAIA (the fictional text goes to the model provider)"
  else
    write_stub
    node "$STATE/stub.mjs" "$STATE/stub.log" "$STUBPORT" >"$STATE/stub.out" 2>&1 &
    echo $! > "$STATE/stub.pid"
    MODEL_ENV=(ANTHROPIC_BASE_URL="http://127.0.0.1:$STUBPORT" ANTHROPIC_API_KEY="fictional-local-only")
    MODE="STAND-IN model (it logs which chapters it was handed to $STATE/stub.log)"
  fi

  cd "$ROOT"
  env -i PATH="$PATH" HOME="$HOME" LC_ALL="$LC_ALL" NODE_ENV=development NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL="postgresql://fictional@127.0.0.1:$PGPORT/walk_fictional" WRITERS_STUDIO_EDITORIAL_ENABLED=1 NEXT_PUBLIC_WS_DEVELOP_STAGE=1 \
    JWT_SECRET="fictional-walk-only-secret-not-used-anywhere-else" "${MODEL_ENV[@]}" \
    nohup npx next dev -p "$APPPORT" > "$STATE/app.log" 2>&1 &
  echo $! > "$STATE/app.pid"
  for i in $(seq 1 60); do grep -q "Ready in" "$STATE/app.log" 2>/dev/null && break; sleep 1; done
  # Record the actual server process listening on our port, if it was started by our npm process.
  LP=$(lsof -nP -t -iTCP:"$APPPORT" -sTCP:LISTEN 2>/dev/null | head -1)
  if [ -n "$LP" ] && pgrep -P "$(cat "$STATE/app.pid")" >/dev/null 2>&1; then echo "$LP" > "$STATE/next.pid"; fi
  echo
  echo "────────────────────────────────────────────────────────────────────────────"
  echo " WALK HARNESS UP — $MODE"
  echo "   open:      http://localhost:$APPPORT/signin      (the real sign-in page)"
  echo "   username:  bwriter        password:  walkpass     (FICTIONAL; this throwaway database only)"
  echo "   novel:     http://localhost:$APPPORT/writers-studio?mode=develop&m=$MS"
  echo "   nonfiction: http://localhost:$APPPORT/writers-studio?mode=develop&m=$MS2"
  echo "   helper:    http://localhost:$APPPORT/writers-studio?mode=develop&m=$MS3   (fictional case material)"
  echo "   structured: http://localhost:$APPPORT/writers-studio?mode=develop&m=$MS4   (parts, chapters, sub-sections)"
  echo "   stop:      $0 down"
  echo "   logs:      $STATE/app.log   $STATE/stub.log"
  echo "────────────────────────────────────────────────────────────────────────────"
}

case "${1:-}" in up) up;; down) down;; *) echo "usage: $0 up|down"; exit 2;; esac

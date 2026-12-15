/* JARVIS disk card (renderer side) — operator-only. Presentation over
 * storage-health-monitor.sh and checkout-lifecycle.sh; owns no deletion logic.
 *
 * Report-only rows (held / orphan / active / custody-evidence) are rendered
 * with a reason and NO button of any kind. The only action on this page is the
 * whole weekly job, confirmed natively by MAIN. Free space is re-read ~3 min
 * after a run because APFS reclaims late.
 */
'use strict';

(function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE_LABEL = { ok: 'Healthy', notice: 'Getting full', urgent: 'Urgent', unknown: 'Not read' };
  const STATE_PILL = { ok: 'good', notice: 'warn', urgent: 'failed', unknown: 'unobserved' };
  const CLS_LABEL = { RECLAIM: 'Clearable by the weekly job', HELD: 'Held — report only', ORPHAN: 'Orphan — report only', ACTIVE: 'In use — report only' };

  const S = {
    status: null, report: null, caches: null, dry: null, run: null,
    busy: null, error: null, recheck: null, // {at, before_gb, timer}
  };

  function fmtKb(kb) {
    if (kb == null) return '—';
    const gb = kb / 1048576;
    return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`;
  }

  function sparkline(points) {
    if (!points || points.length < 2) return '<span class="muted">not enough trend rows</span>';
    const vals = points.map((p) => p.used_pct), lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
    const w = 220, h = 36;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - (v - lo) / (hi - lo) * h).toFixed(1)}`).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Used percent over the last ${vals.length} readings"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="${pts}"/></svg>`;
  }

  function statusCard(m) {
    const st = m.status && m.status.status;
    if (!st) return `<div class="card"><h3>Disk</h3><div class="muted">${m.error ? esc(m.error) : 'Reading free space…'}</div></div>`;
    const d = st.disk;
    const colour = { ok: 'good', notice: 'warn', urgent: 'bad', unknown: 'unob' }[st.state];
    const tr = st.trend;
    const lead = !d ? 'Could not read free space.'
      : `${d.used_pct}% used · ${d.free_gb} GB free of ${d.total_gb} GB`;
    const advice = st.state === 'urgent' ? `Urgent (${st.thresholds.urgent}% or more used). Start the safe cleanup below.`
      : st.state === 'notice' ? `Getting full (${st.thresholds.notice}% or more used). Worth a cleanup soon.`
      : st.state === 'ok' ? `Under ${st.thresholds.notice}% used.` : '';
    return `<div class="callout ${colour === 'good' ? '' : colour === 'warn' ? '' : colour === 'bad' ? 'bad' : 'slate'}" data-disk-state="${esc(st.state)}" style="${st.state === 'urgent' ? 'border-color:var(--bad);background:var(--badSoft);color:var(--bad)' : st.state === 'notice' ? 'border-color:var(--warn);background:var(--warnSoft);color:var(--warn)' : ''}">
      <div style="font-size:20px;font-weight:650">${esc(lead)} <span class="pill ${STATE_PILL[st.state]}">${esc(STATE_LABEL[st.state])}</span></div>
      <div>${esc(advice)} <span class="mono" style="font-size:11px">${esc(st.volume)}</span></div>
    </div>
    <div class="card" style="margin-top:10px"><h3>Trend (storage-trends.csv)</h3>
      <div>${sparkline(tr.points)}</div>
      <div class="muted" style="font-size:12px;margin-top:4px">${tr.last ? `last reading ${esc(tr.last.ts)} · ${tr.last.used_pct}% · ${tr.last.used_gb} GB used` : 'no readings'}${tr.delta_pct != null && tr.points.length > 1 ? ` · ${tr.delta_pct >= 0 ? '+' : ''}${tr.delta_pct} points over ${tr.points.length} readings` : ''}</div>
      ${tr.note ? `<div class="callout slate" style="margin-top:6px">${esc(tr.note)}</div>` : ''}
    </div>`;
  }

  function reportCard(m) {
    const r = m.report;
    const head = `<h3>What can I clear?</h3>`;
    if (m.busy === 'report') return `<div class="card">${head}<div class="muted">Reading every checkout root (about a minute)…</div></div>`;
    if (!r) return `<div class="card">${head}<div class="muted">Read-only list from checkout-lifecycle.sh (report mode). Nothing is changed.</div><div class="actions" style="margin-top:8px"><button class="btn" data-disk="report">Read the list</button></div>${m.reportError ? `<div class="callout bad" style="margin-top:8px">${esc(m.reportError)}</div>` : ''}</div>`;
    const items = r.items || [];
    const reclaim = items.filter((i) => !i.report_only);
    const only = items.filter((i) => i.report_only);
    const group = (cls) => only.filter((i) => i.cls === cls && !i.custody_evidence);
    const cust = only.filter((i) => i.custody_evidence);
    const row = (i) => `<tr data-disk-row="${esc(i.cls)}"><td>${esc(i.name)}</td><td class="mono">${esc(i.size)}</td><td>${esc(i.reason)}</td></tr>`;
    const table = (title, rows) => rows.length ? `<details class="technicalDetails" ${title.startsWith('Clearable') ? 'open' : ''}><summary>${esc(title)} · ${rows.length}</summary><div class="tableWrap"><table><tbody>${rows.map(row).join('')}</tbody></table></div></details>` : '';
    const s = r.summary, sp = r.space;
    return `<div class="card">${head}
      ${s && sp ? `<div style="margin-bottom:8px"><b>${esc(sp.reclaimable)}</b> clearable (${s.reclaimable} tree${s.reclaimable === 1 ? '' : 's'}) · ${esc(sp.held_caches)} of caches in held trees · <b>${esc(sp.held)}</b> held, never touched (${s.held} held, ${s.active} in use, ${s.orphan} orphan)</div>` : '<div class="callout bad">The report was incomplete — summary lines missing. Nothing below should be trusted as a total.</div>'}
      ${table('Clearable by the weekly job (re-checked for custody when it runs)', reclaim)}
      ${table('Held — uncommitted or unpushed work (report only)', group('HELD'))}
      ${table('Custody / evidence folders (report only)', cust)}
      ${table('Orphans — git cannot vouch for them (report only)', group('ORPHAN'))}
      ${table('In use — touched in the last 2 days (report only)', group('ACTIVE'))}
      <div class="muted" style="font-size:11px;margin-top:6px">Read ${new Date(m.reportAt || Date.now()).toLocaleTimeString()} · changed nothing · deletion of anything holding work needs Kelly’s explicit approval, outside this card.</div>
      <div class="actions" style="margin-top:8px"><button class="btn" data-disk="report">Read again</button></div>
    </div>`;
  }

  function cachesCard(m) {
    const c = m.caches;
    return `<div class="card"><h3>Caches (sizes only)</h3>${c ? `<table><tbody>${c.map((x) => `<tr><td>${esc(x.label)}</td><td class="mono">${esc(fmtKb(x.size_kb))}</td><td class="muted">${esc(x.cleanup_clears)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Not read yet.</div>'}
      <div class="actions" style="margin-top:8px"><button class="btn" data-disk="caches">${c ? 'Read again' : 'Read cache sizes'}</button></div></div>`;
  }

  function actionCard(m) {
    const run = m.run, dry = m.dry, rc = m.recheck;
    const busy = m.busy === 'cleanup' || m.busy === 'dry-run';
    let out = '';
    if (m.busy === 'cleanup') out += '<div class="callout slate">Cleanup running… this can take several minutes. Do not close JARVIS.</div>';
    if (m.busy === 'dry-run') out += '<div class="callout slate">Dry run: reading what the cleanup would remove (about a minute)…</div>';
    if (dry && !busy) out += dry.refused ? `<div class="callout bad">${esc(dry.refused)}</div>` : `<div class="callout slate"><b>Dry run — nothing was changed.</b> The weekly job would remove ${dry.reclaimable ? dry.reclaimable.length : 0} tree(s)${dry.space ? ` (${esc(dry.space.reclaimable)})` : ''}: ${dry.reclaimable && dry.reclaimable.length ? esc(dry.reclaimable.map((i) => `${i.name} ${i.size}`).join(', ')) : 'none'}.<div class="mono" style="font-size:11px;margin-top:4px">Real command: ${esc(dry.would_run_for_real)}</div></div>`;
    if (run && !busy) {
      if (run.refused) out += `<div class="callout ${run.refused === 'Cancelled.' ? 'slate' : 'bad'}">${esc(run.refused)}</div>`;
      else {
        const rem = run.removed_known === false ? 'Could not read the cleanup log, so what was removed is unknown — check the output below.'
          : (run.removed && run.removed.length ? `Removed: ${esc(run.removed.map((i) => `${i.name} (${i.size})`).join(', '))}.` : 'No worktrees were removed.');
        out += `<div class="callout ${run.ok ? '' : 'bad'}"><b>${esc(run.exit_meaning || (run.ok ? 'Cleanup finished.' : `Cleanup exited with code ${run.exit_code}.`))}</b> ${rem}
          <div class="mono" style="font-size:11px">${esc(run.command)}</div></div>
          <details class="technicalDetails"><summary>What it printed</summary><div><pre style="white-space:pre-wrap;margin:0">${esc(run.output_tail)}</pre></div></details>`;
        if (rc) out += `<div class="callout slate" data-disk-recheck>${rc.done ? esc(rc.done) : `Re-reading free space in <b>${esc(rc.left)}</b> — APFS reclaims late, so reading now would look like nothing was freed. Before: ${esc(rc.before_gb)} GB free.`}</div>`;
      }
    }
    return `<div class="card"><h3>Safe cleanup</h3>
      <div class="rowPlain">Runs exactly what the Sunday job runs: <span class="mono">storage-health-monitor.sh cleanup</span>. Custody-gated: it removes only trees that are clean, pushed and idle. You will be asked to confirm.</div>
      <div class="actions" style="margin-top:8px">
        <button class="btn" data-disk="dry-run" ${busy ? 'disabled' : ''}>Dry run (changes nothing)</button>
        <button class="btn" data-disk="cleanup" ${busy ? 'disabled' : ''}>Run safe cleanup…</button>
      </div>${out}</div>`;
  }

  function html(m) {
    return `<section class="section"><div class="eyebrow">Operator only</div><h2>Disk</h2>
      ${statusCard(m)}
      ${actionCard(m)}
      ${reportCard(m)}
      ${cachesCard(m)}
      <div class="actions" style="margin-top:10px"><button class="btn" data-disk="status">Re-read free space</button></div>
    </section>`;
  }

  // ---- wiring (browser only) ----
  const root = () => document.getElementById('diskRoot');
  function paint() { const r = root(); if (r) r.innerHTML = html(S); setBadge(); }
  function setBadge() {
    const el = document.querySelector('[data-badge="disk"]');
    const st = S.status && S.status.status;
    if (!el) return;
    const show = st && st.disk && st.state !== 'ok';
    el.textContent = show ? `${st.disk.used_pct}%` : '';
    el.style.visibility = show ? 'visible' : 'hidden';
  }
  async function call(verb) { try { return await window.jarvis.disk(verb); } catch (e) { return { ok: false, refused: String(e && e.message || e) }; } }

  async function readStatus() {
    const r = await call('status');
    if (r.ok) { S.status = r; S.error = null; } else S.error = r.refused || 'Could not read disk status.';
    paint(); return r;
  }
  async function doReport() {
    S.busy = 'report'; paint();
    const r = await call('report'); S.busy = null;
    if (r.report) { S.report = r.report; S.reportAt = r.at; S.reportError = r.ok ? null : 'Report incomplete.'; } else S.reportError = r.refused || 'Report failed.';
    paint();
  }
  async function doCaches() { S.busy = 'caches'; const r = await call('caches'); S.busy = null; if (r.ok) S.caches = r.caches; paint(); }
  async function doDry() { S.busy = 'dry-run'; S.dry = null; paint(); S.dry = await call('dry-run'); S.busy = null; paint(); }
  async function doCleanup() {
    const before = S.status && S.status.status && S.status.status.disk ? S.status.status.disk.free_gb : null;
    S.busy = 'cleanup'; S.run = null; paint();
    const r = await call('cleanup'); S.busy = null; S.run = r;
    if (r && !r.refused && r.recheck_after_ms) startRecheck(r.recheck_after_ms, before);
    paint();
  }
  function startRecheck(ms, before) {
    if (S.recheck && S.recheck.timer) clearInterval(S.recheck.timer);
    const at = Date.now() + ms;
    const rc = { at, before_gb: before == null ? '?' : before, left: '3:00', done: null, timer: null };
    S.recheck = rc;
    rc.timer = setInterval(async () => {
      const left = Math.max(0, at - Date.now());
      rc.left = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
      if (left > 0) { paint(); return; }
      clearInterval(rc.timer); rc.timer = null;
      const r = await readStatus();
      const d = r.ok && r.status.disk;
      rc.done = d ? `After about 3 minutes: ${d.free_gb} GB free (${d.used_pct}% used) — before: ${rc.before_gb} GB free.` : 'Could not re-read free space.';
      paint();
    }, 1000);
  }

  if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-disk]'); if (!b || b.disabled) return;
    const v = b.dataset.disk;
    if (v === 'status') readStatus(); else if (v === 'report') doReport(); else if (v === 'caches') doCaches();
    else if (v === 'dry-run') doDry(); else if (v === 'cleanup') doCleanup();
  });

  const api = {
    view: () => `<div id="diskRoot">${html(S)}</div>`,
    mount: () => { if (!S.status && !S.busy) readStatus(); },
    pollBadge: () => readStatus(),
    html, sparkline, fmtKb, _state: S,
  };
  if (typeof window !== 'undefined') { window.JarvisDisk = api; window.addEventListener('DOMContentLoaded', () => { setTimeout(() => readStatus(), 500); setInterval(() => readStatus(), 300000); }); }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

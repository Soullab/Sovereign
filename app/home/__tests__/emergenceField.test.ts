import { resolveEmergenceSlot, type EmergenceDoors } from '../EmergenceFieldShell';
import { continueWorkHref } from '../emergenceDoors';
import { EMERGENCE_FIELD_HTML } from '../emergenceFieldTemplate';

const WORK_ID = '11111111-2222-4333-8444-555555555555';
const MS_ID = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const DOORS: EmergenceDoors = {
  here: [
    { key: 'journal', label: 'Journal', href: '/journal?from=house' },
    { key: 'reflections', label: 'Reflections', href: '/reflections?from=house' },
    { key: 'sneaky', label: 'Sneaky', href: '//evil.example' },
  ],
  studios: [
    { key: 'writing', label: "Writer's Studio", href: '/writers-studio?from=house' },
    { key: 'pro-astrology', label: 'Astrology Studio', href: '/astrology/pro-preview' },
    { key: 'evil', label: 'Evil', href: '//evil.example' },
  ],
  work: { title: 'A fictional work', href: continueWorkHref(WORK_ID, MS_ID)! },
  skyOpens: true,
};

describe('Emergence Home — the parent alone turns slots into routes', () => {
  it('opens MAIA through the encounter route, carrying no text', () => {
    expect(resolveEmergenceSlot('maia', DOORS)).toBe('/maia/encounter?from=home');
  });

  it('gives every fixed control in the template a destination', () => {
    const fixed = [...EMERGENCE_FIELD_HTML.matchAll(/data-slot="([a-z-]+)"/g), ...EMERGENCE_FIELD_HTML.matchAll(/dataset\.slot='([a-z-]+)'/g)].map((m) => m[1]);
    const cells = [...EMERGENCE_FIELD_HTML.matchAll(/cell\('([a-z-]+)'/g)].map((m) => m[1]);
    expect(fixed.length + cells.length).toBeGreaterThan(4);
    for (const slot of [...fixed, ...cells]) {
      if (slot === 'continue') continue; // depends on the member's Work, tested below
      expect([slot, resolveEmergenceSlot(slot, DOORS)]).toEqual([slot, expect.stringMatching(/^\/[^/]/)]);
    }
    expect(resolveEmergenceSlot('astrology', DOORS)).toBe('/astrology?from=house');
  });

  it('opens astrology from the sky line only for a member the astrology room admits', () => {
    expect(resolveEmergenceSlot('astrology', DOORS)).toBe('/astrology?from=house');
    expect(resolveEmergenceSlot('astrology', { ...DOORS, skyOpens: false })).toBeNull();
  });

  it('opens only the Here · Now places and studios the server listed, and only same-site paths', () => {
    expect(resolveEmergenceSlot('here:journal', DOORS)).toBe('/journal?from=house');
    expect(resolveEmergenceSlot('here:reflections', DOORS)).toBe('/reflections?from=house');
    expect(resolveEmergenceSlot('here:dream', DOORS)).toBeNull();
    expect(resolveEmergenceSlot('here:sneaky', DOORS)).toBeNull();
    expect(resolveEmergenceSlot('studio:pro-astrology', DOORS)).toBe('/astrology/pro-preview');
    expect(resolveEmergenceSlot('studio:pro-studio', DOORS)).toBeNull();
    expect(resolveEmergenceSlot('studio:evil', DOORS)).toBeNull();
    // A place is never reachable under the other list's prefix.
    expect(resolveEmergenceSlot('studio:journal', DOORS)).toBeNull();
    expect(resolveEmergenceSlot('here:pro-astrology', DOORS)).toBeNull();
  });

  it('opens the member\'s own Work in Write mode, and nothing when there is none', () => {
    expect(resolveEmergenceSlot('continue', DOORS))
      .toBe(`/writers-studio?mode=write&m=${MS_ID}&work=${WORK_ID}&from=house`);
    expect(resolveEmergenceSlot('continue', { ...DOORS, work: null })).toBeNull();
  });

  it('builds the Work address only from well-formed ids', () => {
    expect(continueWorkHref(WORK_ID, MS_ID)).toContain('mode=write');
    for (const [w, m] of [[WORK_ID, '../x'], ['x&m=other', MS_ID], [WORK_ID, null], [42, MS_ID]]) {
      expect(continueWorkHref(w, m)).toBeNull();
    }
  });

  it('refuses anything else', () => {
    for (const slot of ['/maia', 'https://example.com', 'toString', '__proto__', 'constructor', 'journal', 'here:', 42, null, undefined]) {
      expect(resolveEmergenceSlot(slot, DOORS)).toBeNull();
    }
  });
});

describe('Emergence Home template', () => {
  const html = EMERGENCE_FIELD_HTML;
  const script = html.slice(html.lastIndexOf('<script>'));

  it('has one fixture seam and fails closed without it', () => {
    expect(html.split('/*__FIXTURE__*/null').length).toBe(2);
    expect(script).toContain('if(!F)return;');
  });

  it('carries no study sample data', () => {
    for (const sample of ['Rowan', 'Salt Letters', 'Winter solstice', 'Review controls', 'Libra rising', 'your 2nd house', 'Pisces Moon']) {
      expect(html).not.toContain(sample);
    }
  });

  it('holds no routes, forms or network calls; it only posts a slot to the parent', () => {
    expect(html).not.toMatch(/<a\s|<form|<textarea/);
    // One field only: the Here · Now search (founder direction 2026-12-13). It is a local filter, never submitted.
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toContain('<input type="search" id="hereFind"');
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|location\s*=|location\.assign|window\.open/);
    expect(script.match(/postMessage\(/g)).toHaveLength(1);
    expect(script).toContain("parent.postMessage({schema:'soullab.field.iframe-intent.v1',nonce:F.nonce,slot:b.dataset.slot},'*')");
  });

  it('writes member text as text, never as markup', () => {
    expect(script).not.toMatch(/innerHTML\s*=\s*[^;]*F\./);
    expect(script).toContain("el('em',null,F.firstName)");
    expect(script).toContain("$('#workTitle').textContent=F.work");
  });

  it('holds its content in one main landmark with one heading', () => {
    expect(html.match(/<main id="home">/g)).toHaveLength(1);
    expect(html.match(/<\/main>/g)).toHaveLength(1);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });

  it('places Talk with MAIA directly beneath the question, in the page flow on every screen', () => {
    expect(html).toMatch(/<h1 class="hello">What's on your mind\?<\/h1>\s*<div class="ask" id="ask">/);
    const askRules = html.match(/\.ask\{[^}]*\}/g) ?? [];
    expect(askRules.length).toBeGreaterThan(0);
    for (const rule of askRules) expect(rule).not.toMatch(/position:fixed|bottom:/);
  });

  it('ends content clear of the safe area', () => {
    expect(html).toContain('#home{padding-bottom:calc(16px + env(safe-area-inset-bottom))!important}');
  });

  it('shows the sky line as quiet text, and makes it a button only when the member may open astrology', () => {
    expect(html).toContain('<span class="sky" id="sky"></span>');
    expect(html).not.toMatch(/<button[^>]*id="sky"/);
    expect(script).toContain("if(F.skyOpens){const b=el('button','sky');b.type='button';b.id='sky';b.dataset.slot='astrology';$('#sky').replaceWith(b)}");
  });

  it('keeps the accepted light through the day and the sky line', () => {
    expect(script).toMatch(/dawn:.*day:.*dusk:.*night:/);
    expect(script).toContain('Moon in ');
  });

  it('leads My Studios with the member\'s studios, then a quiet "All studios", in balanced rows', () => {
    expect(script).toContain("const all=cell('my-studios','my-studios','All studios',false);all.firstChild.classList.add('all');");
    expect(script).toContain("st.replaceChildren(...F.studios.map(s=>cell('studio:'+s.key,STUDIO_GLYPH[s.key]||'studio',s.label,true)),all);");
    expect(script).not.toContain("'My Studios',false)");
    expect(script).toContain('function fitStudios(){');
  });

  it('moves keyboard focus through the studio row in the order it appears on screen', () => {
    // Studios are written in screen order and wrap left to right; nothing reorders focus.
    expect(html).not.toMatch(/tabindex="?[1-9]/i);
    expect(script).not.toMatch(/tabIndex\s*=\s*[1-9]/);
    expect(script).not.toMatch(/flex-direction:\s*row-reverse|order:/);
  });

  it('shades only behind the text over the painting, so it reads at dawn and midday', () => {
    expect(html).toContain('.date::before,.greetline::before,h1.hello::before,.continue::before,.top .mark::before,.top .who::before{content:"";position:absolute;');
    expect(html).toContain('background:rgba(14,10,7,.62);filter:blur(12px)}');
    // The painting itself is never dimmed.
    expect(html).not.toMatch(/\.(?:bg|painting|scene)[^{]*\{[^}]*filter:brightness/);
  });

  it('draws Here · Now from the member\'s places, then Explore and Arrange', () => {
    expect(script).not.toContain("['dream','Dream']");
    expect(script).toContain("F.here.map(p=>cell('here:'+p.key");
    expect(script).toContain("cell('explore','explore','Explore',false),cell('arrange','arrange','Arrange',false)");
  });

  it('shows five Here · Now places and keeps the rest behind a closed More disclosure', () => {
    // Founder direction 2026-12-13: the row exists to limit overwhelm.
    expect(script).toContain('const HERE_SHOWN=5;');
    expect(script).toContain("$('#hereList').replaceChildren(...places.slice(0,HERE_SHOWN),moreCell(extra))");
    expect(script).toContain("rest.replaceChildren(...F.here.slice(HERE_SHOWN).map(mk),cell('explore'");
    expect(html).toContain('<div class="hereMore" id="hereMore" hidden>');
    // A real disclosure: a button that names what it controls, never a slot or a route.
    expect(script).toContain("b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','hereMore')");
    expect(script.slice(script.indexOf('function moreCell('), script.indexOf('function setMore('))).not.toContain('dataset.slot');
    expect(script).toContain("e.key!=='Escape'");
    // Labels shrink with their cell instead of spilling past the panel.
    expect(html).toContain('#hereList li{min-width:0}');
    expect(html).toContain('text-overflow:ellipsis');
  });

  it('searches the member\'s own Here · Now places by name and catalog words, locally', () => {
    const src = script.slice(script.indexOf('const fold='), script.indexOf('function showRest('));
    const F = { here: [
      { key: 'journal', label: 'Journal', terms: ['diary', 'write'] },
      { key: 'divination', label: 'Divination Studio', terms: ['oracle', 'cards'] },
      { key: 'co-lab', label: 'Co-Lab', terms: [] },
      { key: 'relationships', label: 'Relationships', terms: ['people'] },
    ] };
    const matches = new Function('F', `${src}; return matches;`)(F) as (q: string) => { key: string }[];
    const keys = (q: string) => matches(q).map((p) => p.key);
    expect(keys('jour')).toEqual(['journal']);
    expect(keys('CARDS')).toEqual(['divination']);
    expect(keys('divination studio')).toEqual(['divination']);
    expect(keys('co-lab')).toEqual(['co-lab']);
    expect(keys('people')).toEqual(['relationships']);
    expect(keys('nothing like this')).toEqual([]);
    // Labelled, announced, and Escape clears before it closes.
    expect(html).toContain('<label class="sr" for="hereFind">Search your places</label>');
    expect(html).toContain('id="hereCount" role="status" aria-live="polite"');
    expect(script).toContain("if(t&&t.id==='hereFind'&&t.value){e.preventDefault();t.value='';showRest('');return}");
  });

  it('names the Moon\'s sign and phase accurately (checked against astronomy-engine)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const A = require('astronomy-engine');
    const src = script.slice(script.indexOf('function moonSky('), script.indexOf('function sky('));
    const moonSky = new Function(`${src}; return moonSky;`)() as (ms: number) => { moon: number; e: number };
    const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    let worstMoon = 0, worstPhase = 0;
    const start = Date.UTC(2024, 0, 1);
    for (let t = start; t < start + 6 * 365 * 864e5; t += 29 * 3600e3) {
      const p = moonSky(t), when = new Date(t);
      worstMoon = Math.max(worstMoon, gap(p.moon, A.EclipticGeoMoon(when).lon));
      worstPhase = Math.max(worstPhase, gap(p.e, A.MoonPhase(when)));
    }
    expect(worstMoon).toBeLessThan(0.1);
    expect(worstPhase).toBeLessThan(0.1);
  });
});

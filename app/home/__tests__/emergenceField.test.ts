import { resolveEmergenceSlot } from '../EmergenceFieldShell';
import { EMERGENCE_FIELD_HTML } from '../emergenceFieldTemplate';

const STUDIOS = [
  { key: 'writing', label: "Writer's Studio", href: '/writers-studio?from=house' },
  { key: 'pro-astrology', label: 'Astrology Studio', href: '/astrology/pro-preview' },
  { key: 'evil', label: 'Evil', href: '//evil.example' },
];

describe('Emergence Home — the parent alone turns slots into routes', () => {
  it('maps the audited slots and opens MAIA through the encounter route', () => {
    expect(resolveEmergenceSlot('maia', STUDIOS)).toBe('/maia/encounter?from=home');
    expect(resolveEmergenceSlot('continue', STUDIOS)).toBe('/writers-studio?from=house');
    expect(resolveEmergenceSlot('journal', STUDIOS)).toBe('/journal?from=house');
  });

  it('opens only studios the server listed, and only same-site paths', () => {
    expect(resolveEmergenceSlot('studio:pro-astrology', STUDIOS)).toBe('/astrology/pro-preview');
    expect(resolveEmergenceSlot('studio:pro-studio', STUDIOS)).toBeNull();
    expect(resolveEmergenceSlot('studio:evil', STUDIOS)).toBeNull();
  });

  it('refuses anything else', () => {
    for (const slot of ['/maia', 'https://example.com', 'toString', '__proto__', 'constructor', 42, null, undefined]) {
      expect(resolveEmergenceSlot(slot, STUDIOS)).toBeNull();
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
    expect(html).not.toMatch(/<a\s|<form|<input|<textarea/);
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|location\s*=|location\.assign|window\.open/);
    expect(script).toContain("parent.postMessage({schema:'soullab.field.iframe-intent.v1',nonce:F.nonce,slot:b.dataset.slot},'*')");
  });

  it('writes member text as text, never as markup', () => {
    expect(script).not.toMatch(/innerHTML\s*=\s*[^;]*F\./);
    expect(script).toContain("el('em',null,F.firstName)");
    expect(script).toContain("$('#workTitle').textContent=F.work");
  });

  it('keeps the accepted light through the day and the sky line', () => {
    expect(script).toMatch(/dawn:.*day:.*dusk:.*night:/);
    expect(script).toContain('Moon in ');
  });
});

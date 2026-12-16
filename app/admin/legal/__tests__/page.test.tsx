/** @jest-environment node */
import { renderToStaticMarkup } from 'react-dom/server';
import LegalRegulatoryPage from '../page';

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));

describe('/admin/legal', () => {
  it('renders alerts, your actions, gaps with PR links and tracked frameworks', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-20T12:00:00Z'));
    const html = renderToStaticMarkup(<LegalRegulatoryPage />);
    jest.useRealTimers();
    expect(html).toContain('Legal &amp; Regulatory');
    expect(html).toContain('data-testid="legal-alert"');
    expect(html).toContain('Name and engage one independent Class A reviewer');
    expect(html).toContain('https://github.com/Soullab/Sovereign/pull/2484');
    expect(html).toContain('Connecticut Public Act 26-15');
  });
});

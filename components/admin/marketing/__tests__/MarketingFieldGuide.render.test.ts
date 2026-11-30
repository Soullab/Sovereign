/** MKT-CC-03: the guide renders its plain-language sections from shared state. */
import { describe, it, expect } from '@jest/globals';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROADMAP } from '@/lib/marketing/strategicRoadmap2027';
import { MarketingFieldGuide } from '../MarketingFieldGuide';

describe('MarketingFieldGuide', () => {
  it('renders every section with the open questions and glossary', () => {
    const html = renderToStaticMarkup(
      createElement(MarketingFieldGuide, { roadmap: ROADMAP, tasks: {}, studios: {}, canEdit: false, pending: {}, onToggleTask: () => {} }),
    );
    for (const heading of ['Where we are', 'What needs your decision', 'Is it on track?', 'next step', 'll hear']) {
      expect(html).toContain(heading);
    }
    expect(html).toContain('https://github.com/Soullab/Sovereign/issues/2422');
    expect(html).toContain('Readiness gate');
    expect(html).toContain('Reading the release record');
  });
});

#!/usr/bin/env tsx
/**
 * Test render — Chapter 2 only.
 *
 * Validates the production image system (image-anchor / image-opener /
 * image-system / image-end classes + print-book.css) on Ch 2 before
 * extending book-wide.
 *
 * Output:
 *   exports/elemental-alchemy/ch2-test.{md,html,pdf}
 *
 * Run from repo root:
 *   npx tsx scripts/render-ch2-test.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

import { renderHtmlToPdf } from '../lib/manuscript/render/pagedPdf';

const REPO_ROOT = process.cwd();
// The manuscript is private (PRIVATE-CORPUS-01): render the sale edition from private book storage.
const MD_PATH = path.join(process.env.BOOK_PRIVATE_DIR || path.join(REPO_ROOT, 'private-book'), 'elemental-alchemy-kdp-2026-07-03.md');
const CSS_PATH = path.join(REPO_ROOT, 'lib/manuscript/render/print-book.css');
const OUT_DIR = path.join(REPO_ROOT, 'exports/elemental-alchemy');
const TEMP_MD = path.join(OUT_DIR, 'ch2-test.md');
const HTML_OUT = path.join(OUT_DIR, 'ch2-test.html');
const PDF_OUT = path.join(OUT_DIR, 'ch2-test.pdf');

async function main(): Promise<void> {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('[1/5] Extracting Ch 2 + referenced image definitions...');
  if (!fs.existsSync(MD_PATH)) throw new Error(`The sale edition is not in private book storage: ${MD_PATH}`);
  const fullContent = fs.readFileSync(MD_PATH, 'utf-8');
  const ch2Start = fullContent.indexOf('# Chapter 2:');
  const ch3Start = fullContent.indexOf('# Chapter 3:');
  if (ch2Start === -1 || ch3Start === -1) {
    throw new Error('Could not locate Ch 2 / Ch 3 boundaries.');
  }
  const ch2Content = fullContent.substring(ch2Start, ch3Start);

  // Find which images Ch 2 references
  const usedImages = new Set<string>();
  const imgUseRegex = /!\[\]\[(image\d+)\]/g;
  let m;
  while ((m = imgUseRegex.exec(ch2Content)) !== null) {
    usedImages.add(m[1]);
  }

  // Pull matching reference definitions from anywhere in the full doc.
  // Definitions look like:  [image1]: <data:image/png;base64,...>
  const refRegex = /^(\[image\d+\]:[^\n]*)$/gm;
  const allRefs = fullContent.match(refRegex) ?? [];
  const usedRefs = allRefs.filter((ref) => {
    const idMatch = ref.match(/^\[(image\d+)\]:/);
    return idMatch && usedImages.has(idMatch[1]);
  });

  console.log(`    Ch 2 references ${usedImages.size} images; matched ${usedRefs.length} definitions`);

  const tempMd = `${ch2Content}\n\n${usedRefs.join('\n\n')}\n`;
  fs.writeFileSync(TEMP_MD, tempMd, 'utf-8');
  console.log(`    Temp markdown: ${TEMP_MD} (${(tempMd.length / 1024).toFixed(1)} KB)`);

  console.log('[2/5] Converting to HTML via pandoc...');
  const bodyHtml = execSync(`pandoc "${TEMP_MD}" -t html5 --no-highlight`, {
    maxBuffer: 256 * 1024 * 1024,
    encoding: 'utf-8',
  });
  console.log(`    body length: ${(bodyHtml.length / 1024 / 1024).toFixed(2)} MB`);

  console.log('[3/5] Wrapping with print CSS...');
  const css = fs.readFileSync(CSS_PATH, 'utf-8');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Elemental Alchemy — Ch 2 Test</title>
<style>
${css}
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
  fs.writeFileSync(HTML_OUT, html, 'utf-8');
  console.log(`    HTML written: ${HTML_OUT}`);

  console.log('[4/5] Rendering PDF via Paged.js + puppeteer...');
  const startTime = Date.now();
  await renderHtmlToPdf(html, {
    outputPath: PDF_OUT,
    width: '6in',
    height: '9in',
    timeoutMs: 5 * 60 * 1000,
  });
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`    PDF rendered in ${elapsed}s`);

  const stat = fs.statSync(PDF_OUT);
  console.log(`[5/5] Done. PDF: ${PDF_OUT} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('Render failed:', err);
  process.exit(1);
});

/**
 * Creative Collections slice 2B (#2417): every acceptance scenario against the real code.
 * Synthetic files only, in a temporary folder. Needs ffmpeg/ffprobe on PATH.
 *
 * Set CC_2B_REPORT=<file.json> to record each scenario's result for the test report.
 */
import { promises as fs } from 'fs';

import * as gate from '../resourceGate';
import * as review from '../reviewCopy';
import * as scan from '../plaintextScan';
import * as seal from '../seal';
import * as sha from '../sha256';
import * as worker from '../worker';
import { scenarios, type Mods } from './scenarios';

jest.setTimeout(120_000);

const real: Mods = { seal, worker, gate, scan, review, sha };
const results: Record<string, { ok: boolean; detail: string; ms: number }> = {};

afterAll(async () => {
  if (process.env.CC_2B_REPORT) await fs.writeFile(process.env.CC_2B_REPORT, JSON.stringify(results, null, 2));
});

describe('Creative Collections slice 2B: acceptance scenarios (real code)', () => {
  for (const [name, run] of Object.entries(scenarios)) {
    it(name, async () => {
      const t = Date.now();
      try {
        const detail = await run(real);
        results[name] = { ok: true, detail, ms: Date.now() - t };
      } catch (e) {
        results[name] = { ok: false, detail: (e as Error).message, ms: Date.now() - t };
        throw e;
      }
    });
  }
});

describe('FileVault check on this Mac (read-only)', () => {
  const onMac = process.platform === 'darwin' ? it : it.skip;
  onMac('accepts a folder on the FileVault internal drive', async () => {
    // A folder, not a mount point: the first version asked diskutil about the folder and
    // refused every volume, encrypted or not. Found by the slice 2B demo, 6 December.
    expect(await worker.macEncryptedVolumeCheck(require('os').homedir())).toEqual({ ok: true });
  });
  onMac('refuses a folder that is not there', async () => {
    expect((await worker.macEncryptedVolumeCheck('/Volumes/__no_such_vault__')).ok).toBe(false);
  });
});

describe('event log refuses identifying fields', () => {
  it('throws on a filename field', async () => {
    const log = new worker.EventLog('/nonexistent/never-written.jsonl');
    await expect(log.append({ event: 'x', id: 'a', originalName: 'ink.jpg' })).rejects.toThrow(/not allowed/);
  });
});

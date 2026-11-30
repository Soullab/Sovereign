import { requestPortraitDraft, LOST_MESSAGE } from '../requestDraft';

function reply(status: number, body: unknown) {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as unknown as Response;
}

function deps(replies: Array<Response | Error>) {
  let t = 0;
  const fetch = jest.fn(async () => {
    const next = replies.shift();
    if (!next) throw new Error('no more replies');
    if (next instanceof Error) throw next;
    return next;
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sleep: async (ms: number) => { t += ms; }, now: () => t, calls: fetch };
}

describe('requestPortraitDraft', () => {
  it('starts a background job and waits for the draft', async () => {
    const d = deps([
      reply(202, { jobId: 'j', statusUrl: '/api/soul-portrait/generate/j' }),
      reply(200, { state: 'pending' }),
      reply(200, { state: 'pending' }),
      reply(200, { state: 'done', status: 201, previewUrl: '/soul-portrait/preview/p1' }),
    ]);
    expect(await requestPortraitDraft({ name: 'Sam' }, d)).toEqual({ kind: 'done', previewUrl: '/soul-portrait/preview/p1' });
    const startBody = JSON.parse((d.calls.mock.calls[0] as any)[1].body);
    expect(startBody).toEqual({ name: 'Sam', background: true });
    expect((d.calls.mock.calls[1] as any)[0]).toBe('/api/soul-portrait/generate/j');
  });

  it('passes on the server’s own message when the job fails', async () => {
    const d = deps([
      reply(202, { jobId: 'j', statusUrl: '/s' }),
      reply(200, { state: 'done', status: 502, error: 'The Year Ahead came back incomplete' }),
    ]);
    expect(await requestPortraitDraft({}, d)).toEqual({ kind: 'error', message: 'The Year Ahead came back incomplete' });
  });

  it('shows a refusal that answers directly, without polling', async () => {
    const d = deps([reply(403, { error: 'Pro Astrology access required' })]);
    expect(await requestPortraitDraft({}, d)).toEqual({ kind: 'error', message: 'Pro Astrology access required' });
    expect(d.calls).toHaveBeenCalledTimes(1);
  });

  it('reports sign-in', async () => {
    expect(await requestPortraitDraft({}, deps([reply(401, { error: 'Unauthorized' })]))).toEqual({ kind: 'unauthorized' });
  });

  it('rides out a few dropped status reads', async () => {
    const d = deps([
      reply(202, { jobId: 'j', statusUrl: '/s' }),
      new Error('offline'), new Error('offline'),
      reply(200, { state: 'done', status: 201, previewUrl: '/p' }),
    ]);
    expect(await requestPortraitDraft({}, d)).toEqual({ kind: 'done', previewUrl: '/p' });
  });

  it('says the draft may still exist when the job is lost (server restart)', async () => {
    const d = deps([reply(202, { jobId: 'j', statusUrl: '/s' }), reply(404, { state: 'unknown' })]);
    expect(await requestPortraitDraft({}, d)).toEqual({ kind: 'error', message: LOST_MESSAGE });
  });

  it('gives up after its time limit instead of spinning forever', async () => {
    const pending = Array.from({ length: 400 }, () => reply(200, { state: 'pending' }));
    const d = deps([reply(202, { jobId: 'j', statusUrl: '/s' }), ...pending]);
    expect(await requestPortraitDraft({}, d)).toEqual({ kind: 'error', message: LOST_MESSAGE });
  });
});

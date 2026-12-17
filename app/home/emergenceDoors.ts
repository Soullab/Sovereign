/* Emergence Home (#1875): server-side address building. Nothing here enters the iframe. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Writer's Studio's own address for one Work (P4R1HomeController `open`): Write mode on its
 *  manuscript (`m`), the Work for its age gate (`work`, StudioWorkAgeGate), and `from=house`
 *  so the Studio's return comes back Home. The Studio re-verifies ownership when it loads. */
export function continueWorkHref(workId: unknown, manuscriptId: unknown): string | null {
  if (typeof workId !== 'string' || typeof manuscriptId !== 'string' || !UUID.test(workId) || !UUID.test(manuscriptId)) return null;
  return `/writers-studio?${new URLSearchParams({ mode: 'write', m: manuscriptId, work: workId, from: 'house' })}`;
}

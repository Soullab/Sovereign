'use client';

import { useSearchParams } from 'next/navigation';
import P4R1HomeController from '../writers-studio-pc3-live/P4R1HomeController';
import P4R1WriteEditController from '../writers-studio-pc3-live/P4R1WriteEditController';
import P4R1DevelopController from '../writers-studio-pc3-live/P4R1DevelopController';
import P4R1ReviewController from '../writers-studio-pc3-live/P4R1ReviewController';
import P4R1PublishRoom from '../writers-studio-pc3-live/P4R1PublishRoom';
import ListenPilot from '../writers-studio-pc3-live/ListenPilot';
import P4R1ThemeMenu from './P4R1ThemeMenu';
import P4R1BetaFeedback from './P4R1BetaFeedback';
import P4R1BetaJourney from './P4R1BetaJourney';
import { ConstellationArrival } from '../../writers-studio/ConstellationArrival';
import { unifiedModeFrom, type UnifiedStudioMode } from './studioMode';
import StudioWorkAgeGate from '../writers-studio-pc3-live/StudioWorkAgeGate';

export default function P4R1StudioHost({
  defaultMode = 'write',
}: {
  defaultMode?: UnifiedStudioMode;
}) {
  const params = useSearchParams();
  const mode = unifiedModeFrom(params?.get('mode'), defaultMode);

  const room = mode === 'home' ? <P4R1HomeController />
    : mode === 'develop' ? <P4R1DevelopController />
      : mode === 'review' ? <P4R1ReviewController />
        : mode === 'publish' ? <P4R1PublishRoom />
          : mode === 'listen' ? <ListenPilot />
            : <P4R1WriteEditController />;

  return (
    <>
      <P4R1ThemeMenu />
      <P4R1BetaFeedback mode={mode} />
      <P4R1BetaJourney />
      {mode === 'home' && <ConstellationArrival />}
      {/* Founder ruling 2026-11-16 (#1900): a Work whose recorded program requires it asks the age question before any room opens. */}
      {mode === 'home' ? room : (
        <StudioWorkAgeGate key={`${params?.get('work') ?? ''}|${params?.get('m') ?? ''}`} workId={params?.get('work') ?? null} manuscriptId={params?.get('m') ?? null}>
          {room}
        </StudioWorkAgeGate>
      )}
    </>
  );
}

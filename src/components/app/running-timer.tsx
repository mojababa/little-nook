import { cache, Suspense } from "react";

import { runningTimer } from "@/server/projects/work-sessions";
import { currentWorkspaceContext } from "@/server/session";

import { RunningTimerLink } from "./running-timer-link";

/**
 * The member's running work timer, linking to its project; nothing when
 * none runs. It needs the session, so it prerenders as nothing.
 */
export function RunningTimer({ compact = false }: { compact?: boolean }) {
  return (
    <Suspense>
      <LoadedTimer compact={compact} />
    </Suspense>
  );
}

/**
 * The logged-in member's running timer, found once per request: the layout
 * shows it on desktop and again on mobile.
 */
const myRunningTimer = cache(async () => {
  // The page's session check redirects when there's no one to look for.
  const ctx = await currentWorkspaceContext();
  return ctx ? runningTimer(ctx) : null;
});

async function LoadedTimer({ compact }: { compact: boolean }) {
  const timer = await myRunningTimer();
  return timer && <RunningTimerLink timer={timer} compact={compact} />;
}

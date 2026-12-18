import { reloadAppAsync } from 'expo';

import { type CycleState, writeState } from './cycle-state';

/** Recreates the React instance in the same process, as an update restart does. */
export async function restart(state: CycleState, remaining: number): Promise<void> {
  writeState({ ...state, remaining, pendingReload: true });
  await reloadAppAsync(`[repro] restart after cycle ${state.cycle}`);
}

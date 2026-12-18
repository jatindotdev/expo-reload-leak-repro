import { File, Paths } from 'expo-file-system';

/** What survives a reload: the cycle count and how many automatic restarts are left. */
export type CycleState = {
  cycle: number;
  remaining: number;
  delayMs: number;
  pendingReload: boolean;
};

const file = new File(Paths.document, 'repro-state.json');

const coldStart: CycleState = { cycle: 0, remaining: 0, delayMs: 5000, pendingReload: false };

export function readState(): CycleState {
  if (!file.exists) return coldStart;
  try {
    return { ...coldStart, ...JSON.parse(file.textSync()) };
  } catch {
    return coldStart;
  }
}

export function writeState(state: CycleState): void {
  file.writeSync(JSON.stringify(state));
}

/**
 * Runs once per React instance. A restart we asked for counts as the next cycle;
 * anything else (a cold start) starts again at cycle 0.
 */
export function startInstance(): CycleState {
  const saved = readState();
  const state: CycleState = saved.pendingReload
    ? { ...saved, cycle: saved.cycle + 1, pendingReload: false }
    : { ...coldStart, ...autoRunFromEnv() };
  writeState(state);
  return state;
}

/** `EXPO_PUBLIC_RESTARTS=15` at bundle time makes a cold start run 15 restarts on its own. */
function autoRunFromEnv(): Partial<CycleState> {
  const restarts = Number(process.env.EXPO_PUBLIC_RESTARTS ?? 0);
  const delayMs = Number(process.env.EXPO_PUBLIC_RESTART_DELAY_MS ?? coldStart.delayMs);
  return { remaining: Number.isFinite(restarts) ? restarts : 0, delayMs };
}

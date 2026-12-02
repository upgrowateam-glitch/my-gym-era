// Browsers (Safari / Chrome) cannot read the phone's step data, so automatic
// steps only work in the ShamFit app. The web keeps "Log manually".

export type AutoStepsStatus = 'ok' | 'needs_permission' | 'unsupported';
export type AutoStepsSource = 'health_connect' | 'phone' | 'iphone';
export interface DaySteps { date: string; steps: number; distanceMeters: number | null }
export interface AutoStepsResult { status: AutoStepsStatus; source: AutoStepsSource | null; days: DaySteps[] }

export function autoStepsInstalled() {
  return false;
}

export async function readAutoSteps(_ask: boolean): Promise<AutoStepsResult> {
  return { status: 'unsupported', source: null, days: [] };
}

export async function syncAutoSteps(_ask: boolean, _heightCm?: number | null): Promise<AutoStepsResult> {
  return { status: 'unsupported', source: null, days: [] };
}

// Shared helpers for EAS Over-The-Air (OTA) updates.

import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

export const UPDATES_ACTIVE = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

export type UpdateCheckOutcome =
  | { status: 'disabled' }
  | { status: 'up-to-date' }
  | { status: 'downloaded' }
  | { status: 'error'; message: string };

let inFlightCheck: Promise<UpdateCheckOutcome> | null = null;
let lastAutoCheckAt = 0;
const AUTO_CHECK_COOLDOWN_MS = 30_000;

/**
 * Checks EAS Update for a compatible OTA bundle and downloads it if available.
 * Concurrent calls share the same in-flight check.
 */
export function checkAndFetchUpdate(options?: { automatic?: boolean }): Promise<UpdateCheckOutcome> {
  if (!UPDATES_ACTIVE) return Promise.resolve({ status: 'disabled' });
  if (inFlightCheck) return inFlightCheck;

  const now = Date.now();
  if (options?.automatic && now - lastAutoCheckAt < AUTO_CHECK_COOLDOWN_MS) {
    return Promise.resolve({ status: 'up-to-date' });
  }
  lastAutoCheckAt = now;

  inFlightCheck = (async (): Promise<UpdateCheckOutcome> => {
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable && !check.isRollBackToEmbedded) {
        return { status: 'up-to-date' };
      }
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew || fetched.isRollBackToEmbedded) {
        return { status: 'downloaded' };
      }
      return { status: 'up-to-date' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not check for updates.';
      return { status: 'error', message };
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

/** Reloads the app into the most recently downloaded OTA update. */
export async function applyPendingUpdate(): Promise<boolean> {
  if (!UPDATES_ACTIVE) return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

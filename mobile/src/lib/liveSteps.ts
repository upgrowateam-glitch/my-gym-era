/* eslint-disable @typescript-eslint/no-require-imports -- expo-sensors loads only when counting starts */
// Live step counting while the app is open: the phone's step sensor reports
// every few steps, so the Steps card can go up while the person walks.
// `count` = steps since the counter last (re)started; `restart()` sets it back
// to 0 (after those steps were added to the saved daily total).

import { useCallback, useEffect, useState } from 'react';

export function useLiveStepCounter(enabled: boolean) {
  const [count, setCount] = useState(0);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let sub: { remove: () => void } | null = null;
    let stopped = false;
    void (async () => {
      try {
        const { Pedometer } = require('expo-sensors') as typeof import('expo-sensors');
        if (!(await Pedometer.isAvailableAsync())) return;
        let perm = await Pedometer.getPermissionsAsync();
        if (!perm.granted) perm = await Pedometer.requestPermissionsAsync();
        if (!perm.granted || stopped) return;
        setCount(0);
        sub = Pedometer.watchStepCount((r) => setCount(r.steps));
      } catch {
        // No step sensor in this app build / phone: the card still shows the saved total.
      }
    })();
    return () => { stopped = true; sub?.remove(); };
  }, [enabled, round]);

  const restart = useCallback(() => {
    setCount(0);
    setRound((n) => n + 1);
  }, []);

  return { count, restart };
}

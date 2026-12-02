// Browsers cannot read the phone's step sensor: no live counting on the web.
export function useLiveStepCounter(_enabled: boolean) {
  return { count: 0, restart: () => {} };
}

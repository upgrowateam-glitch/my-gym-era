// Incremental rendering helpers so large workout/food libraries open in < 1 frame
// without blocking the JS thread inside a parent ScrollView.

import { useState } from 'react';
import { View } from 'react-native';
import { Button, type Palette } from '@/components/ui/UI';

export function useVisibleCount(total: number, resetKey: string, batch = 24) {
  const [limit, setLimit] = useState(batch);
  const [prevKey, setPrevKey] = useState(resetKey);
  if (resetKey !== prevKey) {
    setPrevKey(resetKey);
    if (limit !== batch) setLimit(batch);
  }
  return {
    limit: Math.min(limit, total),
    remaining: Math.max(0, total - limit),
    showMore: () => setLimit((n) => n + batch),
    showAll: () => setLimit(total),
  };
}

export function PagedFooter({ p, remaining, batch = 24, onMore, onAll }: {
  p: Palette; remaining: number; batch?: number; onMore: () => void; onAll: () => void;
}) {
  if (remaining <= 0) return null;
  const next = Math.min(batch, remaining);
  return (
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center', flexWrap: 'wrap', paddingTop: 6 }}>
      <Button p={p} small kind="outline" icon="chevron-down-outline"
        label={`Show ${next} more (${remaining} left)`} onPress={onMore} />
      {remaining > batch && (
        <Button p={p} small kind="outline" label={`Show all (${remaining} more)`} onPress={onAll} />
      )}
    </View>
  );
}

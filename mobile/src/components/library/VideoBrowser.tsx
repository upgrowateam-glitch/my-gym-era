// Find and pick videos from the library (search + the filter panel), shown
// inside a page. Tapping a card adds or removes it.

import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { WorkoutVideo } from '@/lib/workouts';
import { Field, type Palette } from '@/components/ui/UI';
import { Filters, initialFilters, type FilterValue } from '@/components/filters/Filters';
import { PagedFooter, useVisibleCount } from './PagedFooter';
import { VideoCard } from './VideoCard';
import { applyVideoFilters, videoFilterSections } from './videoFilters';

export function VideoBrowser({ p, videos, selectedIds, onToggle }: {
  p: Palette; videos: WorkoutVideo[]; selectedIds: string[]; onToggle: (v: WorkoutVideo) => void;
}) {
  const [search, setSearch] = useState('');
  const categories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; videoCount: number }>();
    for (const v of videos) {
      const existing = map.get(v.categoryId);
      if (existing) existing.videoCount += 1;
      else map.set(v.categoryId, { id: v.categoryId, name: v.categoryName, videoCount: 1 });
    }
    return [...map.values()];
  }, [videos]);
  const sections = useMemo(() => videoFilterSections(categories, false), [categories]);
  const [filters, setFilters] = useState<FilterValue>(() => initialFilters(sections));
  const shown = useMemo(() => applyVideoFilters(videos, filters, search), [videos, filters, search]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filterKey = useMemo(() => `${search}|${JSON.stringify(filters)}`, [search, filters]);
  const { limit, remaining, showMore, showAll } = useVisibleCount(shown.length, filterKey);
  const visible = useMemo(() => shown.slice(0, limit), [shown, limit]);
  return (
    <View style={{ gap: 10 }}>
      <Field p={p} label="Find exercises" icon="search-outline" value={search} onChangeText={setSearch} placeholder="Exercise, category, equipment" />
      <Filters p={p} sections={sections} value={filters} onChange={setFilters} count={(v) => applyVideoFilters(videos, v, search).length} />
      {shown.length === 0 && <Text style={{ color: p.textSecondary }}>No videos match.</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {visible.map((v) => <VideoCard key={v.id} p={p} video={v} compact selected={selectedSet.has(v.id)} onPress={() => onToggle(v)} />)}
      </View>
      <PagedFooter p={p} remaining={remaining} onMore={showMore} onAll={showAll} />
    </View>
  );
}

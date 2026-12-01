// The Library tab: switch between workout videos and foods.
// Open the foods directly with ?section=foods.

import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Chips, type Palette } from '@/components/ui/UI';
import { FoodsScreen } from '@/components/nutrition/FoodsScreen';
import { LibraryScreen } from './LibraryScreen';

type Section = 'videos' | 'foods';

export function LibraryHub({ p, canEdit, canSend }: { p: Palette; canEdit: boolean; canSend: boolean }) {
  const params = useLocalSearchParams<{ section?: string }>();
  const [section, setSection] = useState<Section>(params.section === 'foods' ? 'foods' : 'videos');
  const [visited, setVisited] = useState<{ videos: boolean; foods: boolean }>({
    videos: section === 'videos',
    foods: section === 'foods',
  });
  // Links like "/admin/library?section=foods" switch even when the tab is already open.
  const [seen, setSeen] = useState(params.section);
  if (params.section !== seen) {
    setSeen(params.section);
    if (params.section === 'foods' || params.section === 'videos') {
      setSection(params.section);
      if (!visited[params.section]) setVisited((cur) => ({ ...cur, [params.section as Section]: true }));
    }
  }
  const select = (next: Section) => {
    setSection(next);
    if (!visited[next]) setVisited((cur) => ({ ...cur, [next]: true }));
  };
  return (
    <View style={{ gap: 16 }}>
      <Chips p={p} value={section} onChange={select} options={[
        { value: 'videos', label: 'Workout videos', icon: 'film-outline' },
        { value: 'foods', label: 'Foods & nutrition', icon: 'nutrition-outline' },
      ]} />
      {visited.videos && (
        <View style={{ display: section === 'videos' ? 'flex' : 'none' }}>
          <LibraryScreen p={p} canEdit={canEdit} canSend={canSend} />
        </View>
      )}
      {visited.foods && (
        <View style={{ display: section === 'foods' ? 'flex' : 'none' }}>
          <FoodsScreen p={p} canEdit={canEdit} canSend={canSend} />
        </View>
      )}
    </View>
  );
}

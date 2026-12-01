// User dashboard.

import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/lib/auth';
import { Avatar, Button, Card, Page, SectionTitle } from '@/components/ui/UI';
import { useApi } from '@/lib/useApi';
import { todayKey, workouts } from '@/lib/workouts';
import { plansApi } from '@/lib/nutrition';
import { useUnreadChatCount } from '@/lib/chat';
import { WorkoutRow } from '@/components/library/WorkoutList';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { USER as p } from '@/theme/palettes';

export default function UserHome() {
  const { user } = useAuth();
  const list = useApi(() => workouts.of('me'), 'workouts:me');
  const diet = useApi(() => plansApi.of('me'), 'nutrition-plans:me');
  const unread = useUnreadChatCount(undefined, !!user);
  if (!user) return null;
  const today = todayKey();
  const todays = (list.data ?? []).filter((w) => w.date === today);
  const next = (list.data ?? []).filter((w) => w.date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const first = user.displayName?.split(' ')[0] || 'there';

  return (
    <Page p={p} kicker="SHAMFIT" title={`Hi, ${first} 👋`} right={<ClientHeaderActions p={p} />}>
      <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar p={p} name={user.displayName || user.email} size={52} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ color: p.text, fontSize: 17, fontWeight: '800' }}>{user.displayName || user.email}</Text>
          <Text style={{ color: p.textSecondary }}>{user.email}</Text>
        </View>
      </Card>

      {user.profileCompleted ? (
        <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Ionicons name="clipboard-outline" size={24} color={p.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Fitness profile</Text>
            <Text style={{ color: p.textSecondary, fontSize: 13 }}>Your goals, BMI, routine, food and sleep.</Text>
          </View>
          <Button p={p} small kind="outline" label="View" onPress={() => router.push('/profile-setup')} />
        </Card>
      ) : (
        <Card p={p} style={{ gap: 12, borderColor: p.accent + '88' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="clipboard-outline" size={26} color={p.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>Complete your fitness profile</Text>
              <Text style={{ color: p.textSecondary, fontSize: 13.5, marginTop: 2 }}>
                About 3 minutes. Helps your trainer plan workouts and nutrition for you.
              </Text>
            </View>
          </View>
          <Button p={p} label="Continue profile" icon="arrow-forward" onPress={() => router.push('/profile-setup')} />
        </Card>
      )}

      <SectionTitle p={p} right={<Button p={p} small kind="outline" label="All workouts" onPress={() => router.push({ pathname: '/wellness', params: { tab: 'workouts' } })} />}>
        Today&apos;s workout
      </SectionTitle>
      {todays.length > 0 ? todays.map((w) => <WorkoutRow key={w.id} p={p} w={w} />) : (
        <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Ionicons name="barbell-outline" size={24} color={p.textSecondary} />
          <Text style={{ color: p.textSecondary, fontSize: 14, flex: 1 }}>
            {list.data === null ? 'Loading…' : next ? 'No workout today. Your next one is below.' : 'No workout for today. Your trainer will send workouts here.'}
          </Text>
        </Card>
      )}
      {todays.length === 0 && next && <WorkoutRow p={p} w={next} />}

      <SectionTitle p={p}>My nutrition</SectionTitle>
      <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="nutrition-outline" size={24} color={diet.data?.current ? p.accent : p.textSecondary} />
        <View style={{ flex: 1 }}>
          {diet.data?.current ? (
            <>
              <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>{diet.data.current.title}</Text>
              <Text style={{ color: p.textSecondary, fontSize: 13 }}>
                {diet.data.current.totals.calories} kcal a day · protein {diet.data.current.totals.protein} g
              </Text>
            </>
          ) : (
            <Text style={{ color: p.textSecondary, fontSize: 14 }}>
              {diet.data === null ? 'Loading…' : 'No nutrition plan yet. Your trainer will send it here.'}
            </Text>
          )}
        </View>
        {diet.data?.current && <Button p={p} small kind="outline" label="View" onPress={() => router.push({ pathname: '/wellness', params: { tab: 'nutrition' } })} />}
      </Card>

      <SectionTitle p={p}>My coach</SectionTitle>
      <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="barbell-outline" size={24} color={p.accent} />
        <Text style={{ color: p.text, fontSize: 15, flex: 1 }}>
          {user.trainerName ? `Your trainer is ${user.trainerName}.` : 'A trainer will be assigned to you soon.'}
        </Text>
        <Button p={p} small kind="outline" label={unread ? `Chat (${unread})` : 'Chat'} icon="chatbubbles-outline"
          onPress={() => router.push('/chat/me')} />
      </Card>

      <SectionTitle p={p} right={<Button p={p} small kind="outline" label="Open" onPress={() => router.push('/report')} />}>
        My progress
      </SectionTitle>
      <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="trending-up-outline" size={24} color={p.accent} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Weight, BMI &amp; weekly report</Text>
          <Text style={{ color: p.textSecondary, fontSize: 13 }}>Log weigh-ins, view daily activity and add progress photos.</Text>
        </View>
        <Button p={p} small kind="outline" label="View" onPress={() => router.push('/report')} />
      </Card>

      <SectionTitle p={p} right={<Button p={p} small kind="outline" label="Open" onPress={() => router.push('/chat/me')} />}>
        Messages &amp; feedback
      </SectionTitle>
      <Card p={p} style={{ gap: 10 }}>
        <Pressable onPress={() => router.push('/chat/me')} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.75 : 1 })}>
          <Ionicons name="chatbubbles-outline" size={24} color={p.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Ask doubts &amp; share feedback</Text>
            <Text style={{ color: p.textSecondary, fontSize: 13 }}>
              {unread ? `${unread} unread message${unread === 1 ? '' : 's'} from your coach.` : 'Workout doubts, diet doubts & feedback history.'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Button p={p} small label="Open chat" icon="chatbubbles-outline" onPress={() => router.push('/chat/me')} />
          <Button p={p} small kind="outline" label="Feedback history" icon="star-outline"
            onPress={() => router.push({ pathname: '/chat/[id]', params: { id: 'me', tab: 'feedback' } })} />
        </View>
      </Card>

      <Button p={p} kind="outline" label="Edit my profile" icon="create-outline" onPress={() => router.push('/more')} />
    </Page>
  );
}

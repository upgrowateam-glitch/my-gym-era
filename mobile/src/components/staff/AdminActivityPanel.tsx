// Phase 10: Admin & Super Admin activity overview panel.
// Displays real-time gym activity metrics, trainer coaching output (7d),
// and the latest activity timeline across workouts, diet plans, signups, and feedback.

import { Text, View } from 'react-native';
import { router } from 'expo-router';
import type { AdminActivityOverview } from '@/lib/notifications';
import { fmt, Loading, Mini, MiniRow, Muted, Panel, PersonRow, shortDate, SubHead } from './DashboardUI';

export function AdminActivityPanel({ activity }: { activity?: AdminActivityOverview | null }) {
  return (
    <Panel title="Activity overview" icon="pulse-outline">
      {!activity ? <Loading /> : (
        <>
          <MiniRow>
            <Mini label="Workouts today" value={`${fmt(activity.summary.workoutsCompletedToday)}/${fmt(activity.summary.workoutsToday)}`} />
            <Mini label="Meals logged today" value={fmt(activity.summary.mealsLoggedToday)} />
            <Mini label="Messages (24h)" value={fmt(activity.summary.messages24h)} />
            <Mini label="Incomplete profiles" value={fmt(activity.summary.incompleteProfiles)} warn={activity.summary.incompleteProfiles > 0} />
          </MiniRow>
          <MiniRow>
            <Mini label="Workouts sent (7d)" value={fmt(activity.summary.workoutsSent7d)} />
            <Mini label="Diet plans (7d)" value={fmt(activity.summary.nutritionPlans7d)} />
            <Mini label="Unassigned users" value={fmt(activity.summary.unassignedUsers)} warn={activity.summary.unassignedUsers > 0} />
          </MiniRow>

          {activity.trainerActivity.length > 0 && (
            <>
              <SubHead>Coach activity (last 7 days)</SubHead>
              {activity.trainerActivity.slice(0, 6).map((t) => (
                <View key={t.uid} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }} numberOfLines={1}>
                      {t.displayName || t.email}
                    </Text>
                    <Text style={{ color: '#9CA3AF', fontSize: 12 }}>
                      {fmt(t.clientCount)} users · {fmt(t.workoutsSent7d)} workouts · {fmt(t.nutritionPlans7d)} diets · {fmt(t.messages7d)} msgs
                    </Text>
                  </View>
                </View>
              ))}
            </>
          )}

          <SubHead>Recent gym activity</SubHead>
          {activity.recentEvents.length === 0 ? (
            <Muted>No recent activity recorded yet.</Muted>
          ) : (
            activity.recentEvents.slice(0, 8).map((ev) => (
              <PersonRow
                key={`${ev.kind}:${ev.id}`}
                name={ev.title}
                detail={ev.subtitle}
                right={shortDate(ev.timestamp)}
                onPress={() => router.push(`/member/${ev.targetId}`)}
              />
            ))
          )}
        </>
      )}
    </Panel>
  );
}

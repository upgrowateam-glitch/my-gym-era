import { ProfileScreen } from '@/components/ProfileScreen';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { USER } from '@/theme/palettes';

export default function UserProfile() {
  return <ProfileScreen p={USER} kicker="MY GYM ERA" headerRight={<ClientHeaderActions p={USER} />} />;
}

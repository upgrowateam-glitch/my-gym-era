import { ProfileScreen } from '@/components/ProfileScreen';
import { ChatHeaderButton } from '@/components/chat/ChatHeaderButton';
import { USER } from '@/theme/palettes';

export default function UserProfile() {
  return <ProfileScreen p={USER} kicker="MY GYM ERA" headerRight={<ChatHeaderButton p={USER} />} />;
}

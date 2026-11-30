import { ProfileScreen } from '@/components/ProfileScreen';
import { MasqueradeCard } from '@/components/staff/MasqueradeSwitch';
import { ADMIN } from '@/theme/palettes';

export default function AdminProfile() {
  return <ProfileScreen p={ADMIN} kicker="ADMIN" extra={<MasqueradeCard p={ADMIN} />} />;
}

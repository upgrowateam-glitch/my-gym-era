import { ProfileScreen } from '@/components/ProfileScreen';
import { MasqueradeCard } from '@/components/staff/MasqueradeSwitch';
import { SUPER } from '@/theme/palettes';

export default function SuperAdminProfile() {
  return <ProfileScreen p={SUPER} kicker="SUPER ADMIN" extra={<MasqueradeCard p={SUPER} />} />;
}

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useTherapist } from '../contexts/TherapistContext';
import { studioApi } from '../api/client';

// סטודיו קסם: Michal (super admin) always; a therapist only while linked to a kid whose team has the studio
// (the server decides - kids/{id}.studioForTeam). Ads stay Michal's. `base` keeps the /t/<id> prefix on links.
export function useStudioAccess() {
  const { user } = useAuth();
  const { isTherapistView, isParentView, practitionerId } = useTherapist();
  const { data, isLoading } = useQuery({
    queryKey: ['studio-access', practitionerId],
    queryFn: () => studioApi.access(),
    enabled: isTherapistView && !!practitionerId,
    staleTime: 5 * 60 * 1000,
  });
  const base = isTherapistView ? `/t/${practitionerId}/studio` : '/studio';
  if (isParentView) return { loading: false, studio: false, ads: false, base };
  if (isTherapistView) return { loading: isLoading, studio: !!data?.data?.studio, ads: false, base };
  return { loading: !user, studio: !!user?.isSuperAdmin, ads: !!user?.isSuperAdmin, base };
}

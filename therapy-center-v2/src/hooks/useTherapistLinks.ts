import { useParams } from 'react-router-dom';
import { useTherapist } from '../contexts/TherapistContext';

export function useTherapistLinks() {
  const { isTherapistView, isParentView, practitionerId } = useTherapist();
  const { kidId: urlKidId } = useParams<{ kidId: string }>();

  const prefix = isParentView
    ? `/p/${urlKidId}`
    : isTherapistView
      ? `/t/${practitionerId}`
      : '';

  return {
    home: () => isParentView ? `/p/${urlKidId}` : `${prefix}/`,
    kidDetail: (kidId: string) => isParentView ? `/p/${kidId}` : `${prefix}/kid/${kidId}`,
    kidGoals: (kidId: string) => `${prefix}/kid/${kidId}/goals`,
    kidWeek: (kidId: string) => `${prefix}/kid/${kidId}/week`,
    kidGames: (kidId: string) => isParentView ? `/p/${kidId}/games` : `${prefix}/kid/${kidId}/games`,
    kidVideos: (kidId: string) => isParentView ? `/p/${kidId}/videos` : `${prefix}/kid/${kidId}/videos`,
    kidKaraoke: (kidId: string) => isParentView ? `/p/${kidId}/karaoke` : `${prefix}/kid/${kidId}/karaoke`,
    kidAgenda: (kidId: string) => isParentView ? `/p/${kidId}/agenda` : `${prefix}/kid/${kidId}/agenda`,
    kidDailyReports: (kidId: string) => isParentView ? `/p/${kidId}/daily-reports` : `${prefix}/kid/${kidId}/daily-reports`,
    kidAgreement: (kidId: string) => isParentView ? `/p/${kidId}/agreement` : `${prefix}/kid/${kidId}/agreement`,
    formNew: (params: { kidId: string; sessionId?: string; date?: string }) => {
      const searchParams = new URLSearchParams();
      searchParams.set('kidId', params.kidId);
      if (params.sessionId) searchParams.set('sessionId', params.sessionId);
      if (params.date) searchParams.set('date', params.date);
      return `${prefix}/form/new?${searchParams.toString()}`;
    },
    formEdit: (formId: string) => `${prefix}/form/${formId}/edit`,
    formView: (formId: string) => `${prefix}/form/${formId}/view`,
    // Meeting form routes — fill/edit are admin-only (no prefix), view works for both
    meetingFormNew: (params: { kidId: string; sessionId?: string; date?: string }) => {
      const searchParams = new URLSearchParams();
      searchParams.set('kidId', params.kidId);
      if (params.sessionId) searchParams.set('sessionId', params.sessionId);
      if (params.date) searchParams.set('date', params.date);
      return `/meeting-form/new?${searchParams.toString()}`;
    },
    meetingFormEdit: (formId: string) => `/meeting-form/${formId}/edit`,
    meetingFormView: (formId: string) => `${prefix}/meeting-form/${formId}/view`,
    summaryView: (summaryId: string) => `${prefix}/summary/${summaryId}/view`,
  };
}

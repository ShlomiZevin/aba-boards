import { useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { IS_DEMO } from './demo/demoFetch';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PayPalScriptProvider } from '@paypal/react-paypal-js';
import TherapistContext from './contexts/TherapistContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Today from './v2/pages/Today';
import Kids from './v2/pages/Kids';
import McpConnect from './v2/pages/McpConnect';
import Studio from './v2/pages/Studio';
import CardsStudio from './v2/pages/CardsStudio';
import Assistant from './v2/pages/Assistant';
import AdsStudio from './v2/pages/AdsStudio';
import { DocPage, GeneralDocs } from './v2/pages/Docs';
import KidDetail from './pages/KidDetail';
import GamePage from './pages/GamePage';
import AgendaPage from './pages/AgendaPage';
import GoalsWeek from './v2/pages/GoalsWeek';
import GamesRoom from './v2/pages/GamesRoom';
import VideosRoom from './v2/pages/VideosRoom';
import KaraokeRoom from './v2/pages/KaraokeRoom';
import VideoPage from './pages/VideoPage';
import DailyReportsPage from './pages/DailyReportsPage';
import GoalsPage from './pages/GoalsPage';
import AgreementPage from './pages/AgreementPage';
import FormFill from './pages/FormFill';
import FormView from './pages/FormView';
import MeetingFormFill from './pages/MeetingFormFill';
import MeetingFormView from './pages/MeetingFormView';
import AllPractitioners from './pages/AllPractitioners';
import Login from './pages/Login';
import Signup from './pages/Signup';
import SubscriptionSuccess from './pages/SubscriptionSuccess';
import SubscriptionCancel from './pages/SubscriptionCancel';
import AdminManagement from './pages/AdminManagement';
import SuperAdminOverview from './pages/SuperAdminOverview';
import BuildModels from './pages/BuildModels';
import NotificationCenter from './pages/NotificationCenter';
import GoalLibraryManager from './pages/GoalLibraryManager';
import FormsOverview from './pages/FormsOverview';
import TherapistNotifications from './pages/TherapistNotifications';
import BoardBuilder from './pages/BoardBuilder';
import ChatCenter from './pages/ChatCenter';
import CrewHours from './pages/CrewHours';
import AllSessions from './pages/AllSessions';
import SummaryView from './pages/SummaryView';
import LandingPage from './pages/LandingPage';
import LandingPageV2 from './pages/LandingPageV2';
import LandingPageV3 from './pages/LandingPageV3';
import LandingNew from './pages/LandingNew';
import MeetingVote from './pages/MeetingVote';
import MeetingRegister from './pages/MeetingRegister';
import MeetingResults from './pages/MeetingResults';
import InstallApp from './pages/InstallApp';
import SlidesIndex from './pages/slides/SlidesIndex';
import SlideRoute from './pages/slides/SlideRoute';
import ParentSlides from './pages/parent-slides/ParentSlides';
import KnowledgeCenter from './pages/knowledge/KnowledgeCenter';
import AutismDSM5 from './pages/knowledge/AutismDSM5';
import KnowledgeStub from './pages/knowledge/KnowledgeStub';
import AppShell from './components/AppShell';
import SubscriptionGate from './components/SubscriptionGate';
import TherapistShell from './components/TherapistShell';
import { setTherapistAuth, setParentAuth } from './api/client';
import './index.css';

// Scroll to top on route change — aggressive multi-strategy for iOS
function scrollToTop() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function ScrollToTop() {
  const { pathname } = useLocation();

  // Before paint
  useLayoutEffect(() => {
    scrollToTop();
  }, [pathname]);

  // After paint + delayed fallback for iOS
  useEffect(() => {
    scrollToTop();
    requestAnimationFrame(scrollToTop);
    const t = setTimeout(scrollToTop, 50);
    return () => clearTimeout(t);
  }, [pathname]);

  return null;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

function TherapistRoutes() {
  const { practitionerId } = useParams<{ practitionerId: string }>();

  // Set auth synchronously so children have it when they first render & query APIs
  setTherapistAuth(practitionerId || null);

  useEffect(() => {
    // Must also set in effect setup — React StrictMode double-invokes effects
    // (setup → cleanup → setup), so cleanup alone would leave _therapistId null.
    setTherapistAuth(practitionerId || null);
    return () => setTherapistAuth(null);
  }, [practitionerId]);

  return (
    <TherapistContext.Provider value={{ isTherapistView: true, isParentView: false, practitionerId: practitionerId || null }}>
      <Routes>
        {/* The agenda has its own full-page look, so it sits outside the shell */}
        <Route path="/kid/:kidId/agenda" element={<AgendaPage />} />
        <Route path="/kid/:kidId/daily-reports/*" element={<DailyReportsPage />} />
        <Route path="/kid/:kidId/video/:videoId" element={<VideoPage />} />
        <Route path="*" element={<TherapistShell><Routes>
          <Route path="/" element={<Today />} />
          <Route path="/kids" element={<Kids />} />
          <Route path="/kid/:kidId" element={<KidDetail />} />
          <Route path="/kid/:kidId/goals" element={<GoalsPage />} />
          <Route path="/kid/:kidId/week" element={<GoalsWeek />} />
          <Route path="/kid/:kidId/games" element={<GamesRoom />} />
          <Route path="/kid/:kidId/game/:gameId" element={<GamePage />} />
          <Route path="/kid/:kidId/videos" element={<VideosRoom />} />
          <Route path="/kid/:kidId/karaoke" element={<KaraokeRoom />} />
          <Route path="/forms" element={<FormsOverview />} />
          <Route path="/notifications" element={<TherapistNotifications />} />
          <Route path="/chat" element={<ChatCenter />} />
          <Route path="/models" element={<BuildModels />} />
          <Route path="/form/new" element={<FormFill />} />
          <Route path="/form/:formId/edit" element={<FormFill />} />
          <Route path="/form/:formId/view" element={<FormView />} />
          <Route path="/meeting-form/:formId/view" element={<MeetingFormView />} />
          <Route path="/summary/:summaryId/view" element={<SummaryView />} />
          <Route path="/docs/:docId" element={<DocPage />} />
          <Route path="/docs" element={<GeneralDocs />} />
          <Route path="/install-app" element={<InstallApp />} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/studio/cards" element={<CardsStudio />} />
          <Route path="/studio/cards/:setId" element={<CardsStudio />} />
          <Route path="*" element={<Navigate to={`/t/${practitionerId}`} replace />} />
        </Routes></TherapistShell>} />
      </Routes>
    </TherapistContext.Provider>
  );
}

function ParentRoutes() {
  const { kidId } = useParams<{ kidId: string }>();

  // Set auth synchronously so KidDetail queries have it on first render
  setParentAuth(kidId || null);

  useEffect(() => {
    // Must also set in effect setup — React StrictMode double-invokes effects
    // (setup → cleanup → setup), so cleanup alone would leave _parentKidId null.
    setParentAuth(kidId || null);
    return () => setParentAuth(null);
  }, [kidId]);

  return (
    <TherapistContext.Provider value={{ isTherapistView: false, isParentView: true, practitionerId: null, parentKidId: kidId || null }}>
      <Routes>
        <Route path="/" element={<KidDetail />} />
        <Route path="/games" element={<GamesRoom />} />
        <Route path="/game/:gameId" element={<GamePage />} />
        <Route path="/videos" element={<VideosRoom />} />
        <Route path="/karaoke" element={<KaraokeRoom />} />
        <Route path="/video/:videoId" element={<VideoPage />} />
        <Route path="/agenda" element={<AgendaPage />} />
        <Route path="/daily-reports/*" element={<DailyReportsPage />} />
        <Route path="/agreement" element={<AgreementPage />} />
        <Route path="/chat" element={<ChatCenter />} />
        <Route path="/models" element={<BuildModels />} />
        <Route path="/form/:formId/view" element={<FormView />} />
        <Route path="/meeting-form/:formId/view" element={<MeetingFormView />} />
        <Route path="/summary/:summaryId/view" element={<SummaryView />} />
        <Route path="/docs/:docId" element={<DocPage />} />
        <Route path="*" element={<Navigate to={`/p/${kidId}`} replace />} />
      </Routes>
    </TherapistContext.Provider>
  );
}

// A parent link that arrived cut (/p/ with no child) - WhatsApp used to link only up to the Hebrew name.
// Show the family what happened instead of the centre's login and signup.
function BrokenParentLink() {
  return (
    <div dir="rtl" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, fontFamily: 'Heebo, Arial, sans-serif' }}>
      <div style={{ maxWidth: 420, background: '#fff', borderRadius: 20, padding: '28px 24px', boxShadow: '0 8px 30px rgba(0,0,0,.08)', textAlign: 'center', lineHeight: 1.6 }}>
        <div style={{ fontSize: 40 }}>🔗</div>
        <h2 style={{ margin: '8px 0', fontSize: 22 }}>הקישור לא נפתח עד הסוף</h2>
        <p style={{ margin: 0, fontSize: 16, color: '#444' }}>
          נראה שרק חלק מהקישור נפתח. אין צורך בסיסמה ואין צורך להירשם.
          <br />בקשו מהמטפלת לשלוח שוב את קישור ההורים, ופתחו אותו בלחיצה.
        </p>
      </div>
    </div>
  );
}

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return null;
  // Remember where they were going, so logging in lands on that page (a shared game link)
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <AppShell>
        <SubscriptionGate>
          {children}
        </SubscriptionGate>
      </AppShell>
    </AuthGuard>
  );
}

// The offline demo is a static bundle that can be opened from any path, so it routes by hash.
function AppRouter({ children }: { children: React.ReactNode }) {
  return IS_DEMO ? <HashRouter>{children}</HashRouter> : <BrowserRouter basename="/therapy">{children}</BrowserRouter>;
}

const PAYPAL_CLIENT_ID = import.meta.env.VITE_PAYPAL_CLIENT_ID || '';

function App() {
  return (
    <PayPalScriptProvider deferLoading={IS_DEMO} options={{
      clientId: PAYPAL_CLIENT_ID,
      vault: true,
      intent: 'subscription',
      currency: 'ILS',
    }}>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppRouter>
          <ScrollToTop />
          <Routes>
            {/* Public */}
            <Route path="/welcome" element={<LandingPage />} />
            <Route path="/welcome-v2" element={<LandingPageV2 />} />
            <Route path="/welcome-v3" element={<LandingPageV3 />} />
            <Route path="/welcome-new" element={<LandingNew />} />
            <Route path="/slides" element={<SlidesIndex />} />
            <Route path="/slides/:slideId" element={<SlideRoute />} />
            <Route path="/parent-guide" element={<ParentSlides backTo="/knowledge" backLabel="מרכז הידע" />} />
            <Route path="/autism-dsm5" element={<AutismDSM5 />} />
            <Route path="/knowledge/topic/:id" element={<KnowledgeStub />} />
            <Route path="/meeting-vote" element={<MeetingVote />} />
            <Route path="/meeting-register" element={<MeetingRegister />} />
            <Route path="/meeting-results" element={<MeetingResults />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/subscription/success" element={<SubscriptionSuccess />} />
            <Route path="/subscription/cancel" element={<SubscriptionCancel />} />

            {/* Protected admin routes — wrapped in AppShell for sidebar navigation */}
            <Route path="/" element={<AdminLayout><Today /></AdminLayout>} />
            <Route path="/kids" element={<AdminLayout><Kids /></AdminLayout>} />
            <Route path="/kid/:kidId" element={<AdminLayout><KidDetail /></AdminLayout>} />
            <Route path="/kid/:kidId/goals" element={<AdminLayout><GoalsPage /></AdminLayout>} />
            <Route path="/kid/:kidId/week" element={<AdminLayout><GoalsWeek /></AdminLayout>} />
            <Route path="/kid/:kidId/agreement" element={<AdminLayout><AgreementPage /></AdminLayout>} />
            <Route path="/kid/:kidId/games" element={<AdminLayout><GamesRoom /></AdminLayout>} />
            <Route path="/kid/:kidId/game/:gameId" element={<AuthGuard><GamePage /></AuthGuard>} />
            <Route path="/kid/:kidId/videos" element={<AdminLayout><VideosRoom /></AdminLayout>} />
            <Route path="/kid/:kidId/karaoke" element={<AdminLayout><KaraokeRoom /></AdminLayout>} />
            <Route path="/kid/:kidId/video/:videoId" element={<AuthGuard><VideoPage /></AuthGuard>} />
            <Route path="/kid/:kidId/agenda" element={<AuthGuard><AgendaPage /></AuthGuard>} />
            <Route path="/kid/:kidId/daily-reports/*" element={<AuthGuard><DailyReportsPage /></AuthGuard>} />
            <Route path="/forms" element={<AdminLayout><FormsOverview /></AdminLayout>} />
            <Route path="/goal-library" element={<AdminLayout><GoalLibraryManager /></AdminLayout>} />
            <Route path="/form/new" element={<AdminLayout><FormFill /></AdminLayout>} />
            <Route path="/form/:formId/edit" element={<AdminLayout><FormFill /></AdminLayout>} />
            <Route path="/form/:formId/view" element={<AdminLayout><FormView /></AdminLayout>} />
            <Route path="/meeting-form/new" element={<AdminLayout><MeetingFormFill /></AdminLayout>} />
            <Route path="/meeting-form/:formId/edit" element={<AdminLayout><MeetingFormFill /></AdminLayout>} />
            <Route path="/meeting-form/:formId/view" element={<AdminLayout><MeetingFormView /></AdminLayout>} />
            <Route path="/summary/:summaryId/view" element={<AdminLayout><SummaryView /></AdminLayout>} />
            <Route path="/docs/:docId" element={<AdminLayout><DocPage /></AdminLayout>} />
            <Route path="/docs" element={<AdminLayout><GeneralDocs /></AdminLayout>} />
            <Route path="/practitioners" element={<AdminLayout><AllPractitioners /></AdminLayout>} />
            <Route path="/crew-hours" element={<AdminLayout><CrewHours /></AdminLayout>} />
            <Route path="/calendar" element={<AdminLayout><AllSessions /></AdminLayout>} />
            <Route path="/notifications" element={<AdminLayout><NotificationCenter /></AdminLayout>} />
            <Route path="/admin-management" element={<AdminLayout><AdminManagement /></AdminLayout>} />
            <Route path="/super-admin" element={<AdminLayout><SuperAdminOverview /></AdminLayout>} />
            <Route path="/models" element={<AdminLayout><BuildModels /></AdminLayout>} />
            <Route path="/chat" element={<AdminLayout><ChatCenter /></AdminLayout>} />
            <Route path="/knowledge" element={<AdminLayout><KnowledgeCenter /></AdminLayout>} />
            <Route path="/board-builder" element={<AdminLayout><BoardBuilder /></AdminLayout>} />
            <Route path="/board-builder/:kidId" element={<AdminLayout><BoardBuilder /></AdminLayout>} />
            <Route path="/install-app" element={<AdminLayout><InstallApp /></AdminLayout>} />
            <Route path="/mcp-connect" element={<AdminLayout><McpConnect /></AdminLayout>} />
            <Route path="/assistant" element={<AdminLayout><Assistant /></AdminLayout>} />
            <Route path="/studio" element={<AdminLayout><Studio /></AdminLayout>} />
            <Route path="/studio/cards" element={<AdminLayout><CardsStudio /></AdminLayout>} />
            <Route path="/studio/cards/:setId" element={<AdminLayout><CardsStudio /></AdminLayout>} />
            <Route path="/studio/ads" element={<AdminLayout><AdsStudio /></AdminLayout>} />
            <Route path="/studio/ads/:adId" element={<AdminLayout><AdsStudio /></AdminLayout>} />

            {/* Public board builder — PIN-protected, no admin auth */}
            <Route path="/build/:kidId" element={<BoardBuilder isPublic />} />

            {/* Therapist routes — no auth required, URL is the identity */}
            <Route path="/t/:practitionerId/*" element={<TherapistRoutes />} />

            {/* Parent read-only view — public, no auth */}
            <Route path="/p/:kidId/*" element={<ParentRoutes />} />
            <Route path="/p" element={<BrokenParentLink />} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppRouter>
      </AuthProvider>
    </QueryClientProvider>
    </PayPalScriptProvider>
  );
}

export default App;

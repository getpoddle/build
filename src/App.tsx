import { useState, useEffect, useRef, lazy, Suspense, type ReactNode } from 'react';
import { CheckCircle, Mail, RefreshCw, AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import ErrorBoundary, { PageErrorBoundary } from './components/ErrorBoundary';
import { supabase, oauthRedirectCode } from './lib/supabase';
import { updatePageSEO, injectNoIndex } from './lib/seo';
import { pageview } from './lib/analytics';
import Auth from './pages/Auth';
import GuestHome from './pages/GuestHome';
import Navigation from './components/Navigation';
import InstallPrompt from './components/InstallPrompt';
import CookieConsent from './components/CookieConsent';
import { ToastContainer, useToast } from './components/Toast';
import { useUserWorkspaces, workspaceMetadataQuery } from './hooks/useWorkspaceAccess';
import { useQueryClient } from '@tanstack/react-query';

const EnterpriseDeveloper = lazy(() => import('./pages/EnterpriseDeveloper'));
const Home = lazy(() => import('./pages/Home'));
const Profile = lazy(() => import('./pages/Profile'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const PublicAssumption = lazy(() => import('./pages/PublicAssumption'));
const AppIcons = lazy(() => import('./pages/AppIcons'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsOfService = lazy(() => import('./pages/TermsOfService'));
const ContactUs = lazy(() => import('./pages/ContactUs'));
const Pricing = lazy(() => import('./pages/Pricing'));
const SystemHealth = lazy(() => import('./pages/SystemHealth'));
const Workspaces = lazy(() => import('./pages/Workspaces'));
const Organization = lazy(() => import('./pages/Organization'));
const DecisionMapPage = lazy(() => import('./pages/DecisionMapPage'));
const DecisionTrailPage = lazy(() => import('./pages/DecisionTrailPage'));
const DecisionRecordPage = lazy(() => import('./pages/DecisionRecordPage'));
const GovernanceDashboardPage = lazy(() => import('./pages/GovernanceDashboardPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const HowPoddleWorksPage = lazy(() => import('./pages/HowPoddleWorksPage'));
const AgentWorkforcePage = lazy(() => import('./pages/AgentWorkforcePage'));
const DecisionAssurancePage = lazy(() => import('./pages/DecisionAssurancePage'));
const DecisionExposurePage = lazy(() => import('./pages/DecisionExposurePage'));
const IntelligencePage = lazy(() => import('./pages/IntelligencePage'));
const DecisionLedgerPage = lazy(() => import('./pages/DecisionLedgerPage'));
const MyApprovalsPage = lazy(() => import('./pages/MyApprovalsPage'));
const Overview = lazy(() => import('./pages/Overview'));
const JoinPlatform = lazy(() => import('./pages/JoinPlatform'));
const JoinOrganization = lazy(() => import('./pages/JoinOrganization'));
const Advisory = lazy(() => import('./pages/Advisory'));
const About = lazy(() => import('./pages/About'));
const WorkspaceHub = lazy(() => import('./pages/WorkspaceHub'));
const WorkspaceSettings = lazy(() => import('./pages/WorkspaceSettings'));
const JoinWorkspace = lazy(() => import('./pages/JoinWorkspace'));
const PaymentSuccess = lazy(() => import('./pages/PaymentSuccess'));
const Blog = lazy(() => import('./pages/Blog'));
const BlogPost = lazy(() => import('./pages/BlogPost'));
const Subprocessors = lazy(() => import('./pages/Subprocessors'));
const Team = lazy(() => import('./pages/Team'));
const TeamsConnect = lazy(() => import('./pages/TeamsConnect'));
const TeamsAuthPopup = lazy(() => import('./pages/TeamsAuthPopup'));
const TeamsTabSignIn = lazy(() => import('./pages/TeamsTabSignIn'));
const TeamsCaptureDecision = lazy(() => import('./pages/TeamsCaptureDecision'));

function RouteFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function AppContent() {
  const { user, session, loading, isPasswordRecovery, clearPasswordRecovery, signupEmailPending, clearSignupEmailPending, resendConfirmation, oauthError, pendingDeletion, clearPendingDeletion, signOut } = useAuth();
  // Teams personal tab: reuse the existing Poddle app, not a second dashboard.
  const isTeamsTab = window.location.pathname === '/teams/app';

  const queryClient = useQueryClient();
  const { workspaces: userWorkspaces, loading: workspacesLoading, error: workspacesError } = useUserWorkspaces();
  const hasNoWorkspace = !workspacesLoading && !workspacesError && !!user && userWorkspaces.length === 0;
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendSent, setResendSent] = useState(false);
  const [resending, setResending] = useState(false);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === 'true');
  const [openGroups, setOpenGroups] = useState<string[]>(() => ['decisions', 'governance', 'intelligence']);
  const handleToggleGroup = (id: string) => {
    setOpenGroups(prev => prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id]);
  };

  const handleToggleSidebar = () => {
    setSidebarCollapsed(v => {
      const next = !v;
      localStorage.setItem('sidebarCollapsed', String(next));
      return next;
    });
  };

  const handleResend = async () => {
    if (!signupEmailPending || resendCooldown > 0) return;
    setResending(true);
    await resendConfirmation(signupEmailPending);
    setResending(false);
    setResendSent(true);
    setResendCooldown(60);
    cooldownRef.current = setInterval(() => {
      setResendCooldown(prev => {
        if (prev <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  useEffect(() => {
    return () => { if (cooldownRef.current) clearInterval(cooldownRef.current); };
  }, []);
  const { toasts, dismissToast } = useToast();

    const [currentPage, setCurrentPage] = useState(() => {
    const pathname = window.location.pathname;
    if (pathname === '/terms') return 'terms';
    if (pathname === '/privacy') return 'privacy';
    if (pathname === '/subprocessors') return 'subprocessors';
    if (pathname === '/pricing') return 'pricing';
    if (pathname === '/contact-us' || pathname === '/contact') return 'contact-us';
    if (pathname === '/about') return 'about';
    if (pathname === '/advisory') return 'advisory';
    if (pathname === '/team') return 'team';
    const hash = window.location.hash.substring(1);
    if (hash.startsWith('decision-record/')) return 'decision-record';
    if (hash.startsWith('decision-trail/')) return 'decision-trail';
    const persistentPages = new Set([
  'profile',
  'decision-map',
  'decision-trail',
  'my-approvals',
  'decision-ledger',
  'overview',
  'governance',
  'intelligence',
  'reports',
  'agent-workforce',
  'decision-assurance',
  'decision-exposure',
  'organization',
  'enterprise-api',
  'system-health',
  'admin-panel',
  'app-icons',
  'pricing',
  'workspaces',
]);

if (persistentPages.has(hash)) {
      return hash;
    }
    if (hash === 'admin-panel' || hash === 'app-icons') {
      return hash;
    }
    if (hash === 'subprocessors') return 'subprocessors';
    if (hash === 'team') return 'team';
    if (hash === 'blog') return 'blog';
    if (hash.startsWith('blog/')) return 'blog-post';
    const saved = sessionStorage.getItem('currentPage');
    if (!saved || saved === 'auth' || saved === 'home') return 'overview';
    return saved;
  });
  const navigationStartRef = useRef<number | null>(null);

  const [assumptionId, setAssumptionId] = useState<string | null>(null);
  const onboardingCheckedRef = useRef(false);
  const [firstSignInWorkspaceId, setFirstSignInWorkspaceId] = useState<string | null>(() => sessionStorage.getItem('firstSignInWorkspaceId'));
  const firstSignInRef = useRef<string | null>(sessionStorage.getItem('firstSignInWorkspaceId'));
  const [confirmingEmail, setConfirmingEmail] = useState(false);
  const [confirmResult, setConfirmResult] = useState<'success' | 'error' | 'already' | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [firstSignInInProgress, setFirstSignInInProgress] = useState(false);

  const handleRestoreAccount = async () => {
    setRestoring(true);
    try {
      if (!session?.access_token) { setRestoring(false); return; }
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const res = await fetch(`${supabaseUrl}/functions/v1/restore-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) { setRestoring(false); return; }
      clearPendingDeletion();
    } catch { setRestoring(false); }
  };

  const handleContinueDeletion = async () => {
    await signOut();
  };
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  useEffect(() => {
    if (navigationStartRef.current === null) return;
    if (import.meta.env.DEV) {
      console.debug(`[navigation] ${currentPage} ${Math.round(performance.now() - navigationStartRef.current)}ms`);
    }
    navigationStartRef.current = null;
  }, [currentPage, workspaceId]);
  const [workspaceInitialTab, setWorkspaceInitialTab] = useState<string | undefined>(undefined);
  const [intelligenceInitialTab, setIntelligenceInitialTab] = useState<string | undefined>(undefined);
  const [joinToken, setJoinToken] = useState<string | null>(null);
  const [blogSlug, setBlogSlug] = useState<string | null>(() => {
    const hash = window.location.hash.substring(1);
    if (hash.startsWith('blog/')) return hash.slice('blog/'.length) || null;
    return null;
  });

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const pathname = window.location.pathname;
    if (pathname === '/terms') { setCurrentPage('terms'); return; }
    if (pathname === '/privacy') { setCurrentPage('privacy'); return; }
    if (pathname === '/subprocessors') { setCurrentPage('subprocessors'); return; }
    if (pathname === '/pricing') { setCurrentPage('pricing'); return; }
    if (pathname === '/contact-us' || pathname === '/contact') { setCurrentPage('contact-us'); return; }

    if (urlParams.get('payment_success') === '1') {
      setCurrentPage('payment-success');
      return;
    }

    const confirmToken = urlParams.get('confirm');
    if (confirmToken) {
      history.replaceState(null, '', '/');
      setConfirmingEmail(true);
      (async () => {
        try {
          const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
          const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
          const res = await fetch(`${supabaseUrl}/functions/v1/confirm-email`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${anonKey}`,
            },
            body: JSON.stringify({ token: confirmToken }),
          });
          const data = await res.json();
          if (res.ok && data.success) {
            if (data.alreadyConfirmed) {
              setConfirmResult('already');
              setConfirmingEmail(false);
              return;
            }

            if (data.autoSignInToken && data.email) {
              try {
                const { error: otpError } = await supabase.auth.verifyOtp({
                  type: 'magiclink',
                  email: data.email,
                  token: data.autoSignInToken,
                });
                if (!otpError) {
                  setConfirmResult(null);
                  setConfirmingEmail(false);
                  return;
                }
                console.error('Auto sign-in verifyOtp failed:', otpError.message);
              } catch (otpErr) {
                console.error('Auto sign-in exception:', otpErr);
              }
            }

            setConfirmResult('success');
          } else {
            setConfirmResult('error');
          }
        } catch {
          setConfirmResult('error');
        } finally {
          setConfirmingEmail(false);
        }
      })();
      return;
    }

    const deepLinkWorkspaceId = urlParams.get('workspace');
    if (deepLinkWorkspaceId) {
      history.replaceState(null, '', `#workspace/${deepLinkWorkspaceId}`);
      setWorkspaceId(deepLinkWorkspaceId);
      setCurrentPage('workspace-hub');
      sessionStorage.setItem('currentPage', 'workspace-hub');
      return;
    }

      const checkForSpecialRoutes = () => {
      const pathname = window.location.pathname;
      if (pathname === '/about') { setCurrentPage('about'); return; }
      if (pathname === '/advisory') { setCurrentPage('advisory'); return; }
      if (pathname === '/team') { setCurrentPage('team'); return; }
      if (pathname === '/contact-us' || pathname === '/contact') { setCurrentPage('contact-us'); return; }

      const hash = window.location.hash.substring(1);

      const fswId = firstSignInRef.current;
      if (hasNoWorkspace && (hash === '' || hash === 'home')) {
        if (fswId) {
          history.replaceState(null, '', `#workspace/${fswId}`);
          setWorkspaceId(fswId);
          setWorkspaceInitialTab('chat');
          setCurrentPage('workspace-hub');
          sessionStorage.setItem('currentPage', 'workspace-hub');
        } else {
          history.replaceState(null, '', '#workspaces');
          setCurrentPage('workspaces');
          sessionStorage.setItem('currentPage', 'workspaces');
        }
        return;
      }

      if (hash === 'app-icons') { setCurrentPage('app-icons'); return; }
      if (hash === 'admin-panel') { setCurrentPage('admin-panel'); return; }
      if (hash === 'privacy') { setCurrentPage('privacy'); return; }
      if (hash === 'terms') { setCurrentPage('terms'); return; }
      if (hash === 'contact-us') { setCurrentPage('contact-us'); return; }
      if (hash === 'pricing') { setCurrentPage('pricing'); return; }
      if (hash.startsWith('payment-success')) { setCurrentPage('payment-success'); return; }
      if (hash === 'system-health') { setCurrentPage('system-health'); return; }
      if (hash === 'subprocessors') { setCurrentPage('subprocessors'); return; }
      if (hash === 'team') { setCurrentPage('team'); return; }
      if (hash === 'advisory') { setCurrentPage('advisory'); return; }
      if (hash === 'about') { setCurrentPage('about'); return; }
      if (hash === 'blog') { setCurrentPage('blog'); return; }
      if (hash.startsWith('blog/')) {
        const slug = hash.slice('blog/'.length);
        if (slug) { setBlogSlug(slug); setCurrentPage('blog-post'); }
        return;
      }

      if (hash.startsWith('assumption/')) {
        const id = hash.split('/')[1];
        if (id && id.trim()) {
          setAssumptionId(id.trim());
          setCurrentPage('assumption');
        }
        return;
      }

      if (hash.startsWith('workspace/') || hash.startsWith('workspace-settings/') || hash.startsWith('war-room/')) {
        injectNoIndex();
      }

      if (hash === 'profile') {
        setCurrentPage('profile');
        sessionStorage.setItem('currentPage', 'profile');
        return;
      }

      if (hash === 'workspaces') {
        setCurrentPage('workspaces');
        sessionStorage.setItem('currentPage', 'workspaces');
        return;
      }

      if (hash === 'enterprise-api') {
        setCurrentPage('enterprise-api');
        sessionStorage.setItem('currentPage', 'enterprise-api');
        return;
      }

      if (hash === 'organization') {
        setCurrentPage('organization');
        sessionStorage.setItem('currentPage', 'organization');
        return;
      }

      if (hash === 'decision-map') {
        setCurrentPage('decision-map');
        sessionStorage.setItem('currentPage', 'decision-map');
        return;
      }

      if (hash.startsWith('decision-trail/')) {
        setCurrentPage('decision-trail');
        sessionStorage.setItem('currentPage', 'decision-trail');
        return;
      }

      if (hash === 'decision-trail') {
        setCurrentPage('decision-trail');
        sessionStorage.setItem('currentPage', 'decision-trail');
        return;
      }

      if (hash.startsWith('decision-record/')) {
        setWorkspaceId(hash.split('/')[1] || null);
        setCurrentPage('decision-record');
        sessionStorage.setItem('currentPage', 'decision-record');
        return;
      }

      if (hash === 'governance') {
        setCurrentPage('governance');
        sessionStorage.setItem('currentPage', 'governance');
        return;
      }

      if (hash === 'intelligence') {
        setCurrentPage('intelligence');
        sessionStorage.setItem('currentPage', 'intelligence');
        return;
      }

      if (hash === 'reports') {
        setCurrentPage('reports');
        sessionStorage.setItem('currentPage', 'reports');
        return;
      }

      if (hash === 'how-poddle-works') {
        setCurrentPage('how-poddle-works');
        sessionStorage.setItem('currentPage', 'how-poddle-works');
        return;
      }

      if (hash === 'agent-workforce') {
        setCurrentPage('agent-workforce');
        sessionStorage.setItem('currentPage', 'agent-workforce');
        return;
      }
      if (hash === 'decision-assurance') {
        setCurrentPage('decision-assurance');
        sessionStorage.setItem('currentPage', 'decision-assurance');
        return;
      }

      if (hash === 'decision-exposure') {
        setCurrentPage('decision-exposure');
        sessionStorage.setItem('currentPage', 'decision-exposure');
        return;
      }

      if (hash === 'decision-ledger') {
        setCurrentPage('decision-ledger');
        sessionStorage.setItem('currentPage', 'decision-ledger');
        return;
      }

      if (hash === 'overview') {
        setCurrentPage('overview');
        sessionStorage.setItem('currentPage', 'overview');
        return;
      }

      if (hash === 'my-approvals') {
        setCurrentPage('my-approvals');
        sessionStorage.setItem('currentPage', 'my-approvals');
        return;
      }

      if (hash.startsWith('workspace/')) {
        const id = hash.split('/')[1];
        if (id && id.trim()) {
          setWorkspaceId(id.trim());
          setCurrentPage('workspace-hub');
          sessionStorage.setItem('currentPage', 'workspace-hub');
        }
        return;
      }

      if (hash.startsWith('workspace-settings/')) {
        const id = hash.split('/')[1];
        if (id && id.trim()) {
          setWorkspaceId(id.trim());
          setCurrentPage('workspace-settings');
          sessionStorage.setItem('currentPage', 'workspace-settings');
        }
        return;
      }

      if (hash.startsWith('join-platform/')) {
        const token = hash.split('/')[1];
        if (token && /^[a-f0-9]{64}$/.test(token)) {
          setJoinToken(token);
          setCurrentPage('join-platform');
        }
        return;
      }
      if (hash.startsWith('join-org/')) {
        const token = hash.split('/')[1];
        if (token && token.trim()) {
          setJoinToken(token.trim());
          setCurrentPage('join-organization');
        }
        return;
      }

      if (hash.startsWith('join/')) {
        const token = hash.split('/')[1];
        if (token && token.trim()) {
          setJoinToken(token.trim());
          setCurrentPage('join-workspace');
        }
        return;
      }

    };

    if (!oauthRedirectCode) {
      checkForSpecialRoutes();
    }

    const handleHashChange = () => {
      const fswId = firstSignInRef.current;
      if (hasNoWorkspace) {
        const hash = window.location.hash.substring(1);
        if (hash === '' || hash === 'home') {
          if (fswId) {
            history.replaceState(null, '', `#workspace/${fswId}`);
            setWorkspaceId(fswId);
            setWorkspaceInitialTab('chat');
            setCurrentPage('workspace-hub');
            sessionStorage.setItem('currentPage', 'workspace-hub');
          } else {
            history.replaceState(null, '', '#workspaces');
            setCurrentPage('workspaces');
            sessionStorage.setItem('currentPage', 'workspaces');
          }
          return;
        }
      }
      checkForSpecialRoutes();
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, []);

  useEffect(() => {
    updatePageSEO(currentPage, undefined, !!user);
    pageview(`/${currentPage}`, document.title);
  }, [currentPage, user]);

  useEffect(() => {
    if (user) {
      const pendingToken = sessionStorage.getItem('pendingInviteToken');
      if (pendingToken) {
        sessionStorage.removeItem('pendingInviteToken');
        onboardingCheckedRef.current = true;
        setJoinToken(pendingToken);
        setCurrentPage('join-workspace');
        history.replaceState(null, '', `#join/${pendingToken}`);
        return;
      }
      const pendingOrgToken = sessionStorage.getItem('pendingOrgInviteToken');
      const pendingPlatformToken = sessionStorage.getItem('pendingPlatformInviteToken');
      if (pendingPlatformToken && /^[a-f0-9]{64}$/.test(pendingPlatformToken)) {
        sessionStorage.removeItem('pendingPlatformInviteToken');
        onboardingCheckedRef.current = true;
        setJoinToken(pendingPlatformToken);
        setCurrentPage('join-platform');
        history.replaceState(null, '', `#join-platform/${pendingPlatformToken}`);
        return;
      }
      if (pendingOrgToken) {
        sessionStorage.removeItem('pendingOrgInviteToken');
        onboardingCheckedRef.current = true;
        setJoinToken(pendingOrgToken);
        setCurrentPage('join-organization');
        history.replaceState(null, '', `#join-org/${pendingOrgToken}`);
        return;
      }
      if (!onboardingCheckedRef.current) {
        onboardingCheckedRef.current = true;
        (async () => {
          if (currentPage === 'admin-panel') return;
          setFirstSignInInProgress(true);
          try {
            if (!session?.access_token) return;
            const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
            const res = await fetch(`${supabaseUrl}/functions/v1/first-sign-in`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`,
              },
            });
            const data = await res.json();
            if (res.ok && data.firstSignIn && data.workspaceId) {
              sessionStorage.setItem('firstSignInWorkspaceId', data.workspaceId);
              firstSignInRef.current = data.workspaceId;
              setFirstSignInWorkspaceId(data.workspaceId);
              setWorkspaceId(data.workspaceId);
              setWorkspaceInitialTab('chat');
              if (currentPage !== 'enterprise-api') {
                setCurrentPage('workspace-hub');
                sessionStorage.setItem('currentPage', 'workspace-hub');
                history.replaceState(null, '', `#workspace/${data.workspaceId}`);
              }
            }
          } catch {
          } finally {
            setFirstSignInInProgress(false);
          }
        })();
      }
    } else if (!loading) {
      onboardingCheckedRef.current = false;
      sessionStorage.removeItem('firstSignInWorkspaceId');
      firstSignInRef.current = null;
      setFirstSignInWorkspaceId(null);
      setFirstSignInInProgress(false);
    }
  }, [user, session, loading]);

  useEffect(() => {
    if (firstSignInInProgress) return;
    if (hasNoWorkspace && !firstSignInWorkspaceId && (currentPage === 'home' || currentPage === 'overview' || currentPage === 'auth')) {
      setCurrentPage('workspaces');
      sessionStorage.setItem('currentPage', 'workspaces');
      history.replaceState(null, '', '#workspaces');
    }
  }, [hasNoWorkspace, firstSignInWorkspaceId, currentPage, firstSignInInProgress]);

  const handleNavigate = (page: string, idParam?: string | boolean, _userId?: string, _editMode?: boolean | string, initialTab?: string) => {
    navigationStartRef.current = performance.now();
    const routeId = typeof idParam === 'string' ? idParam : undefined;
    if (user && routeId && page === 'workspace-hub') {
      const authorizedWorkspace = userWorkspaces.find(workspace => workspace.id === routeId);
      if (authorizedWorkspace) {
        queryClient.setQueryData(workspaceMetadataQuery(user.id, routeId).queryKey, authorizedWorkspace);
      }
    }
    if (page === 'home' && hasNoWorkspace) {
      if (firstSignInWorkspaceId) {
        setWorkspaceId(firstSignInWorkspaceId);
        setWorkspaceInitialTab('chat');
        setCurrentPage('workspace-hub');
        sessionStorage.setItem('currentPage', 'workspace-hub');
        history.pushState(null, '', `#workspace/${firstSignInWorkspaceId}`);
      } else {
        setCurrentPage('workspaces');
        sessionStorage.setItem('currentPage', 'workspaces');
        history.pushState(null, '', '#workspaces');
      }
      return;
    }
    if (page === 'decision-record' && routeId) {
      setWorkspaceId(routeId);
      setCurrentPage('decision-record');
      sessionStorage.setItem('currentPage', 'decision-record');
      history.pushState(null, '', `#decision-record/${routeId}`);
      return;
    }

    if (page === 'intelligence') {
      setIntelligenceInitialTab(initialTab);
      setCurrentPage('intelligence');
      sessionStorage.setItem('currentPage', 'intelligence');
      history.pushState(null, '', '#intelligence');
      return;
    }

    if (page === 'workspace-hub' && routeId) {
      setWorkspaceId(routeId);
      setWorkspaceInitialTab(initialTab);
      setCurrentPage('workspace-hub');
      sessionStorage.setItem('currentPage', 'workspace-hub');
      history.pushState(null, '', `#workspace/${routeId}`);
      return;
    }

    if (page === 'workspace-settings' && routeId) {
      setWorkspaceId(routeId);
      setCurrentPage('workspace-settings');
      sessionStorage.setItem('currentPage', 'workspace-settings');
      history.pushState(null, '', `#workspace-settings/${routeId}`);
      return;
    }

    if (page === 'blog') {
      setCurrentPage('blog');
      history.pushState(null, '', '#blog');
      return;
    }

    if (page === 'blog-post' && routeId) {
      setBlogSlug(routeId);
      setCurrentPage('blog-post');
      history.pushState(null, '', `#blog/${routeId}`);
      return;
    }

    if (page === 'about' || page === 'advisory' || page === 'team' || page === 'contact-us') {
      setCurrentPage(page);
      sessionStorage.setItem('currentPage', page);
      history.pushState(null, '', `/${page}`);
      return;
    }

    setCurrentPage(page);
    sessionStorage.setItem('currentPage', page);

    const hashMap: Record<string, string> = {
      home: '',
      profile: 'profile',
      pricing: 'pricing',
      workspaces: 'workspaces',
      'payment-success': 'payment-success',
      'decision-map': 'decision-map',
      'decision-trail': 'decision-trail',
      overview: 'overview',
      governance: 'governance',
      intelligence: 'intelligence',
      reports: 'reports',
      'how-poddle-works': 'how-poddle-works',
      'agent-workforce': 'agent-workforce',
      'decision-assurance': 'decision-assurance',
      'decision-exposure': 'decision-exposure',
      organization: 'organization',
    };

    const newHash = hashMap[page] ?? page;
    if (page === 'home') {
      history.pushState(null, '', '/');
    } else {
      history.pushState(null, '', `#${encodeURIComponent(newHash)}`);
    }
  }; // End handleNavigate

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-slate-600">Loading Poddle...</p>
        </div>
      </div>
    );
  }

  if (isPasswordRecovery) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ResetPassword onDone={clearPasswordRecovery} />
      </Suspense>
    );
  }

  if (signupEmailPending) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-cyan-500/5 to-transparent" />
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-cyan-400/30 to-blue-500/30 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-gradient-to-tr from-blue-400/30 to-cyan-500/30 rounded-full blur-3xl" />
        <div className="max-w-md w-full relative z-10">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-3 mb-2">
              <div className="w-14 h-14 bg-gradient-to-br from-blue-600 to-cyan-600 rounded-2xl flex items-center justify-center shadow-2xl shadow-blue-500/30">
                <CheckCircle className="w-8 h-8 text-white" />
              </div>
              <h1 className="text-4xl font-bold tracking-tight">
                <span style={{ color: '#0B4AA2', fontWeight: 700 }}>Poddle</span><span style={{ color: '#C7A95F', fontWeight: 400, marginLeft: '0.15em' }}>AI</span>
              </h1>
            </div>
          </div>
          <div className="bg-white rounded-3xl shadow-2xl p-8 border border-slate-200 text-center">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5"
              style={{ background: 'linear-gradient(135deg, rgba(37,99,235,0.1), rgba(6,182,212,0.1))', border: '1px solid rgba(37,99,235,0.2)' }}
            >
              <Mail className="w-8 h-8 text-blue-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Confirm your email</h2>
            <p className="text-slate-500 text-sm leading-relaxed mb-1">We sent a confirmation link to</p>
            <p className="font-bold text-slate-800 text-sm mb-4">{signupEmailPending}</p>
            <p className="text-slate-500 text-sm leading-relaxed mb-6">
              Click the link in that email to verify your account and get started.
              Your account will not be active until the link is clicked.
            </p>

            <div className="bg-slate-50 rounded-xl p-4 mb-6 text-left text-xs text-slate-500 space-y-1.5">
              <p className="font-semibold text-slate-700 text-sm mb-2">Didn't receive it?</p>
              <p>Check your spam or junk folder.</p>
              <p>Make sure <span className="font-medium text-slate-700">{signupEmailPending}</span> is correct.</p>
              <p>Confirmation emails arrive within 2 minutes.</p>
            </div>

            {resendSent && (
              <p className="text-green-600 text-sm font-medium mb-4">
                Confirmation email resent — check your inbox.
              </p>
            )}

            <button
              onClick={handleResend}
              disabled={resending || resendCooldown > 0}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold border transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ borderColor: 'rgba(37,99,235,0.3)', color: '#2563eb', background: 'rgba(37,99,235,0.04)' }}
            >
              {resending ? (
                <span className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend confirmation email'}
            </button>

            <button
              onClick={clearSignupEmailPending}
              className="mt-3 w-full py-2.5 text-sm text-slate-400 hover:text-slate-600 transition-colors"
            >
              Use a different email address
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (confirmingEmail || confirmResult) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-cyan-500/5 to-transparent" />
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-cyan-400/30 to-blue-500/30 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-gradient-to-tr from-blue-400/30 to-cyan-500/30 rounded-full blur-3xl" />
        <div className="max-w-md w-full relative z-10">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-3 mb-2">
              <div className="w-14 h-14 bg-gradient-to-br from-blue-600 to-cyan-600 rounded-2xl flex items-center justify-center shadow-2xl shadow-blue-500/30">
                {confirmingEmail ? (
                  <div className="w-7 h-7 border-3 border-white border-t-transparent rounded-full animate-spin" />
                ) : confirmResult === 'success' ? (
                  <CheckCircle className="w-8 h-8 text-white" />
                ) : confirmResult === 'already' ? (
                  <CheckCircle className="w-8 h-8 text-white" />
                ) : (
                  <Mail className="w-8 h-8 text-white" />
                )}
              </div>
              <h1 className="text-4xl font-bold tracking-tight">
                <span style={{ color: '#0B4AA2', fontWeight: 700 }}>Poddle</span><span style={{ color: '#C7A95F', fontWeight: 400, marginLeft: '0.15em' }}>AI</span>
              </h1>
            </div>
          </div>
          <div className="bg-white rounded-3xl shadow-2xl p-8 border border-slate-200 text-center">
            {confirmingEmail ? (
              <>
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Confirming your email...</h2>
                <p className="text-slate-500 text-sm">Please wait while we verify your email address.</p>
              </>
            ) : confirmResult === 'success' ? (
              <>
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Email confirmed!</h2>
                <p className="text-slate-500 text-sm leading-relaxed mb-6">
                  Your email has been confirmed. You can now sign in to your account.
                </p>
                <button
                  onClick={() => { setConfirmResult(null); window.location.href = '/'; }}
                  className="w-full gradient-primary btn-primary py-3.5 text-white font-bold text-base"
                >
                  Continue to Sign In
                </button>
              </>
            ) : confirmResult === 'already' ? (
              <>
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Already confirmed</h2>
                <p className="text-slate-500 text-sm leading-relaxed mb-6">
                  Your email was already confirmed. You can sign in to your account.
                </p>
                <button
                  onClick={() => { setConfirmResult(null); window.location.href = '/'; }}
                  className="w-full gradient-primary btn-primary py-3.5 text-white font-bold text-base"
                >
                  Continue to Sign In
                </button>
              </>
            ) : (
              <>
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Confirmation failed</h2>
                <p className="text-slate-500 text-sm leading-relaxed mb-6">
                  This confirmation link is invalid or has expired. Please request a new one.
                </p>
                <button
                  onClick={() => { setConfirmResult(null); window.location.href = '/'; }}
                  className="w-full gradient-primary btn-primary py-3.5 text-white font-bold text-base"
                >
                  Back to Sign In
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (user && pendingDeletion) {
    return <RestoreAccountPrompt onRestore={handleRestoreAccount} onContinueDeletion={handleContinueDeletion} restoring={restoring} />;
  }

  const wrap = (node: ReactNode) => (
    <Suspense fallback={<RouteFallback />}>{node}</Suspense>
  );

  if (window.location.pathname === '/teams/connect') {
    return wrap(<TeamsConnect />);
  }


  if (currentPage === 'app-icons') return wrap(<AppIcons />);
  if (currentPage === 'privacy') return (
    <div className="flex bg-slate-50 min-h-screen">
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
      <div className="flex-1 xl-sidebar-margin" style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}>
        <Suspense fallback={<RouteFallback />}><PrivacyPolicy /></Suspense>
        <div className="xl:hidden" style={{ height: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }} />
      </div>
    </div>
  );
  if (currentPage === 'terms') return (
    <div className="flex bg-slate-50 min-h-screen">
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
      <div className="flex-1 xl-sidebar-margin" style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}>
        <Suspense fallback={<RouteFallback />}><TermsOfService /></Suspense>
        <div className="xl:hidden" style={{ height: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }} />
      </div>
    </div>
  );
  if (currentPage === 'subprocessors') return (
    <div className="flex bg-slate-50 min-h-screen">
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
      <div className="flex-1 xl-sidebar-margin" style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}>
        <Suspense fallback={<RouteFallback />}><Subprocessors /></Suspense>
        <div className="xl:hidden" style={{ height: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }} />
      </div>
    </div>
  );
  if (currentPage === 'contact-us') return (
    <div className="flex bg-slate-50 min-h-screen">
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
      <div className="flex-1 xl-sidebar-margin" style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}>
        <Suspense fallback={<RouteFallback />}><ContactUs /></Suspense>
        <div className="xl:hidden" style={{ height: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }} />
      </div>
    </div>
  );
  if (currentPage === 'pricing') return (
    <div className="flex bg-slate-50 min-h-screen">
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
      <div className="flex-1 xl-sidebar-margin" style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}>
        <Suspense fallback={<RouteFallback />}><Pricing /></Suspense>
        <div className="xl:hidden" style={{ height: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }} />
      </div>
    </div>
  );
  if (currentPage === 'system-health') return wrap(<SystemHealth />);
  if (currentPage === 'payment-success') return wrap(<PaymentSuccess onNavigate={handleNavigate} />);

  if (currentPage === 'assumption' && assumptionId) {
    return wrap(<PublicAssumption assumptionId={assumptionId} onNavigate={handleNavigate} />);
  }

  if (currentPage === 'join-workspace' && joinToken) {
    return wrap(<JoinWorkspace token={joinToken} onNavigate={handleNavigate} />);
  }

  if (currentPage === 'join-platform' && joinToken) {
    return wrap(<JoinPlatform token={joinToken} onNavigate={handleNavigate} />);
  }
  if (currentPage === 'join-organization' && joinToken) {
    return wrap(<JoinOrganization token={joinToken} onNavigate={handleNavigate} />);
  }

  if (currentPage === 'blog') {
    return wrap(<Blog onNavigate={handleNavigate} />);
  }

  if (currentPage === 'blog-post' && blogSlug) {
    return wrap(<BlogPost slug={blogSlug} onNavigate={handleNavigate} />);
  }

  if (currentPage === 'team') {
    return wrap(<Team onNavigate={handleNavigate} />);
  }

  if (currentPage === 'advisory') {
    return wrap(<Advisory onNavigate={handleNavigate} />);
  }

  if (currentPage === 'about') {
    return wrap(<About onNavigate={handleNavigate} />);
  }

  if (window.location.pathname === '/teams/capture') {
    return <Suspense fallback={<RouteFallback />}><TeamsCaptureDecision /></Suspense>;
  }

  if (window.location.pathname === '/teams/auth-popup') {
    return <Suspense fallback={<RouteFallback />}><TeamsAuthPopup /></Suspense>;
  }

  // Admin portal must be reachable signed out: it carries its own
  // admin-credential sign-in gate (AdminAuth).
  if (currentPage === 'admin-panel') return wrap(<AdminPanel />);
  if (window.location.pathname === '/developers') return user ? wrap(<EnterpriseDeveloper key={user.id} />) : <Auth />;

  if (!user && isTeamsTab) {
    if (window.self === window.top) return <Auth />;
    return <Suspense fallback={<RouteFallback />}><TeamsTabSignIn /></Suspense>;
  }

  if (!user) {
    if (oauthError) {
      return <Auth />;
    }
    if (currentPage === 'auth' || currentPage === 'enterprise-api') return <Auth />;
    return (
      <div className="min-h-screen bg-slate-50">
        <Navigation currentPage={currentPage} onNavigate={handleNavigate} collapsed={sidebarCollapsed} onToggleCollapsed={handleToggleSidebar} hideDashboard={hasNoWorkspace} />
        <div style={{ paddingTop: 'calc(4rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }}>
          <GuestHome onNavigate={handleNavigate} />
        </div>
        <CookieConsent onNavigate={handleNavigate} />
      </div>
    );
  }

  const activePage = currentPage === 'auth' ? 'home' : currentPage;

  return (
    <div className="flex" style={{ height: '100dvh', overflow: 'hidden' }}>
      <Navigation
        currentPage={activePage}
        onNavigate={handleNavigate}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={handleToggleSidebar}
        hideDashboard={hasNoWorkspace}
        primaryWorkspaceId={userWorkspaces[0]?.id ?? null}
        openGroups={openGroups}
        onToggleGroup={handleToggleGroup}
      />
      <main
        className="flex-1 overflow-x-hidden overflow-y-auto min-w-0 xl-sidebar-margin flex flex-col"
        style={{ paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))' }}
      >
        <div className="flex-1">
          <PageErrorBoundary resetKey={`${activePage}-${workspaceId}-${workspaceInitialTab}`}>
            <Suspense fallback={<RouteFallback />}>
              {activePage === 'home' && !hasNoWorkspace && <Home key="home" onNavigate={handleNavigate} />}
              {activePage === 'overview' && <Overview key="overview" onNavigate={handleNavigate} />}
              {activePage === 'profile' && <Profile key="profile-settings" onNavigate={handleNavigate} />}
              {activePage === 'workspaces' && <Workspaces key="workspaces" onNavigate={handleNavigate} />}
              {activePage === 'enterprise-api' && <EnterpriseDeveloper key={user.id} embedded />}
              {activePage === 'organization' && <Organization key="organization" onNavigate={handleNavigate} />}
              {activePage === 'decision-map' && <DecisionMapPage key="decision-map" onNavigate={handleNavigate} />}
              {activePage === 'decision-trail' && <DecisionTrailPage key="decision-trail" onNavigate={handleNavigate} />}
              {activePage === 'governance' && <GovernanceDashboardPage key="governance" onNavigate={handleNavigate} />}
              {activePage === 'reports' && <ReportsPage key="reports" onNavigate={handleNavigate} />}
              {activePage === 'how-poddle-works' && <HowPoddleWorksPage key="how-poddle-works" onNavigate={handleNavigate} />}
              {activePage === 'agent-workforce' && <AgentWorkforcePage key="agent-workforce" />}
              {activePage === 'decision-assurance' && <DecisionAssurancePage key="decision-assurance" onNavigate={handleNavigate} />}
              {activePage === 'decision-exposure' && <DecisionExposurePage key="decision-exposure" onNavigate={handleNavigate} />}
              {activePage === 'intelligence' && <IntelligencePage key="intelligence" onNavigate={handleNavigate} initialTab={intelligenceInitialTab} />}
              {activePage === 'decision-ledger' && <DecisionLedgerPage key="decision-ledger" onNavigate={handleNavigate} />}
              {activePage === 'decision-record' && <DecisionRecordPage key={workspaceId || 'missing'} workspaceId={workspaceId} onNavigate={handleNavigate} />}
              {activePage === 'my-approvals' && <MyApprovalsPage key="my-approvals" />}
              {activePage === 'workspace-hub' && workspaceId && (
                <WorkspaceHub
                  key={`workspace-hub-${workspaceId}`}
                  workspaceId={workspaceId}
                  initialTab={workspaceInitialTab}
                  onBack={() => handleNavigate('workspaces')}
                  onSettings={() => handleNavigate('workspace-settings', workspaceId)}
                  onNavigate={handleNavigate}
                  onEntityClick={(_id, _type) => {}}
                />
              )}
              {activePage === 'workspace-settings' && workspaceId && (
                <WorkspaceSettings
                  key={`workspace-settings-${workspaceId}`}
                  workspaceId={workspaceId}
                  onBack={() => handleNavigate('workspace-hub', workspaceId)}
                  onNavigate={handleNavigate}
                />
              )}
              {activePage === 'privacy' && <PrivacyPolicy />}
              {activePage === 'terms' && <TermsOfService />}
              {activePage === 'subprocessors' && <Subprocessors />}
              {activePage === 'pricing' && <Pricing />}
            </Suspense>
            <div className="xl:hidden" style={{ height: 'calc(5.5rem + env(safe-area-inset-bottom, 0px))' }} />
          </PageErrorBoundary>
        </div>
        <footer className="bg-white border-t border-slate-200 py-5 hidden xl:block">
          <div className="px-8">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
              <span>&copy; 2026 Poddle, Inc.</span>
              <div className="flex gap-5">
                <a href="#pricing" className="hover:text-slate-600 transition-colors">Pricing</a>
                <a href="#privacy" className="hover:text-slate-600 transition-colors">Privacy</a>
                <a href="#terms" className="hover:text-slate-600 transition-colors">Terms</a>
                <a href="#subprocessors" className="hover:text-slate-600 transition-colors">Sub-processors</a>
                <a href="/contact" className="hover:text-slate-600 transition-colors">Contact Us</a>
                <a href="https://calendly.com/olu-poddleme/30min" target="_blank" rel="noopener noreferrer" className="hover:text-slate-600 transition-colors">Book a Demo</a>
              </div>
            </div>
          </div>
        </footer>
      </main>
      <InstallPrompt />
      <CookieConsent onNavigate={handleNavigate} />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function RestoreAccountPrompt({ onRestore, onContinueDeletion, restoring }: { onRestore: () => void; onContinueDeletion: () => void; restoring: boolean }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'var(--app-bg)' }}>
      <div className="max-w-md w-full panel-raised p-6" style={{ boxShadow: 'var(--shadow-xl)' }}>
        <div className="flex items-start gap-3 mb-5">
          <div className="flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)' }}>
            <AlertTriangle className="w-5 h-5" style={{ color: '#b45309' }} />
          </div>
          <div>
            <h2 className="display-heading text-lg mb-1.5">Account Deletion Pending</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--app-text-secondary)' }}>
              You previously requested to delete your account. Would you like to restore it,
              or continue with deletion?
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <button
            onClick={onRestore}
            disabled={restoring}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all disabled:opacity-50"
            style={{ background: 'var(--signal)', color: 'var(--ink-950)' }}
          >
            {restoring ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
            {restoring ? 'Restoring…' : 'Restore My Account'}
          </button>
          <button
            onClick={onContinueDeletion}
            disabled={restoring}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all disabled:opacity-50"
            style={{ background: 'transparent', color: 'var(--app-text-muted)', border: '1px solid var(--app-border)' }}
          >
            Continue with Deletion
          </button>
        </div>
      </div>
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <AppContent />
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;

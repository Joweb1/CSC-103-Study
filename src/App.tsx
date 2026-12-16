import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Home,
  LogIn,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  Trophy,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch, signInWithGoogle, signOutUser, subscribeAuth } from './lib/firebase';
import {
  getGuestSession,
  getOfflineStorageStats,
  getOfflineTopics,
  saveOfflineBundle,
} from './lib/offlineDb';
import {
  clearSavedActiveMatch,
  getTabActiveGameCode,
  loadSavedActiveMatch,
  markTabInActiveGame,
  saveActiveMatch,
} from './lib/activeMatchStorage';
import { safeScrollToTop, safeStorageGet, safeStorageSet } from './lib/browserCompat';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type { ActiveMatchResumeInfo, AuthState, CourseTopic, MainTab, PublicRoomSummary } from './types';
import { CourseEmblemSvg } from './components/Illustrations';
import { HomeView } from './components/HomeView';
import type { LeaderboardEntry } from './components/LeaderboardView';
import {
  FlashcardChoiceModal,
  InstallAppModal,
  WelcomeSignInModal,
} from './components/AppPopups';

const PlayView = React.lazy(() =>
  import('./components/PlayView').then((m) => ({ default: m.PlayView }))
);
const FlashcardsView = React.lazy(() =>
  import('./components/FlashcardsView').then((m) => ({ default: m.FlashcardsView }))
);
const CbtView = React.lazy(() =>
  import('./components/CbtView').then((m) => ({ default: m.CbtView }))
);
const ProfileView = React.lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const LeaderboardView = React.lazy(() =>
  import('./components/LeaderboardView').then((m) => ({ default: m.LeaderboardView }))
);
const AdminView = React.lazy(() => import('./components/AdminView'));

const WELCOME_SEEN_KEY = 'csc103_welcome_seen';
const INSTALL_OPT_OUT_KEY = 'csc103_install_opt_out';

type PrimaryNavTab = 'home' | 'decks' | 'leaderboard' | 'profile';

const PRIMARY_TABS: readonly PrimaryNavTab[] = ['home', 'decks', 'leaderboard', 'profile'];

function isPrimaryTab(tab: MainTab): tab is PrimaryNavTab {
  return (PRIMARY_TABS as readonly string[]).includes(tab);
}

const SECONDARY_PAGE_TITLES: Record<Exclude<MainTab, PrimaryNavTab>, string> = {
  play: 'Flashcard Game',
  cbt: 'CBT Practice',
  saved: 'Saved Practice',
  admin: 'Admin Dashboard',
};

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'error' | 'success';
}

export default function App() {
  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = safeStorageGet('local', 'csc103_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [lastPrimaryTab, setLastPrimaryTab] = useState<PrimaryNavTab>('home');
  const [isDeckStudyOpen, setIsDeckStudyOpen] = useState(false);

  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(null);
  const [initialCbtCode, setInitialCbtCode] = useState<string | null>(null);
  const [initialDeckTopicId, setInitialDeckTopicId] = useState<number | null>(null);

  const [authState, setAuthState] = useState<AuthState>({
    loading: true,
    authenticated: false,
    user: null,
    isSuperAdmin: false,
    emailVerified: false,
    claimableGuestSessionsCount: 0,
  });

  const [topics, setTopics] = useState<CourseTopic[]>([]);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [offlineCardsCount, setOfflineCardsCount] = useState(0);
  const [serverIssue, setServerIssue] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeMatch, setActiveMatch] = useState<ActiveMatchResumeInfo | null>(null);
  const [resumeRequest, setResumeRequest] = useState<ActiveMatchResumeInfo | null>(null);

  // Modals: Flashcard choice, First-visit Welcome Sign-In, Signed-in PWA Install Prompt
  const [flashcardChoiceOpen, setFlashcardChoiceOpen] = useState(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return safeStorageGet('local', WELCOME_SEEN_KEY) === '1';
  });
  const [installOptOut, setInstallOptOut] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return safeStorageGet('local', INSTALL_OPT_OUT_KEY) === '1';
  });
  const [installDismissedSession, setInstallDismissedSession] = useState(false);

  const handleCloseWelcome = useCallback(() => {
    setWelcomeDismissed(true);
    safeStorageSet('local', WELCOME_SEEN_KEY, '1');
  }, []);

  const handleNeverAskInstall = useCallback(() => {
    setInstallOptOut(true);
    setInstallDismissedSession(true);
    safeStorageSet('local', INSTALL_OPT_OUT_KEY, '1');
  }, []);

  const navigateTo = useCallback(
    (next: MainTab) => {
      if (isPrimaryTab(activeTab)) {
        setLastPrimaryTab(activeTab);
      }
      if (isPrimaryTab(next)) {
        setLastPrimaryTab(next);
      }
      if (activeTab === 'play' && next !== 'play') {
        // Leaving the Play screen via navigation (not explicit Leave Game): keep localStorage for Home resume card, clear tab auto-hijack
        markTabInActiveGame(null);
      }
      setIsDeckStudyOpen(false);
      setActiveTab(next);
      safeScrollToTop();
    },
    [activeTab]
  );

  const handleGoBack = useCallback(() => {
    if (activeTab === 'play') {
      markTabInActiveGame(null);
    }
    setIsDeckStudyOpen(false);
    setActiveTab(lastPrimaryTab);
    safeScrollToTop();
  }, [activeTab, lastPrimaryTab]);

  const notify = useCallback((message: string, tone: 'info' | 'error' | 'success' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Sync dark/light class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    safeStorageSet('local', 'csc103_theme', theme);
  }, [theme]);

  // Parse deep-link URLs (?room=CODE or ?cbt=CODE)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      const cbtParam = params.get('cbt');
      if (roomParam && roomParam.trim().length >= 4) {
        setInitialRoomCode(roomParam.trim().toUpperCase());
        setActiveTab('play');
      } else if (cbtParam && cbtParam.trim().length >= 4) {
        setInitialCbtCode(cbtParam.trim().toUpperCase());
        setActiveTab('cbt');
      }
    } catch {
      // ignore malformed URL query strings on legacy browsers
    }
  }, []);

  const refreshAuthMe = useCallback(async (): Promise<boolean> => {
    if (!isOnline) {
      setAuthState((prev) => ({ ...prev, loading: false }));
      return false;
    }
    try {
      const res = await apiFetch('/api/me');
      if (res.ok) {
        const data = await res.json();
        const isAuthed = Boolean(data.authenticated);
        setAuthState({
          loading: false,
          authenticated: isAuthed,
          user: data.user ?? null,
          isSuperAdmin: Boolean(data.isSuperAdmin),
          emailVerified: Boolean(data.emailVerified),
          claimableGuestSessionsCount: Number(data.claimableGuestSessionsCount ?? 0),
        });
        return isAuthed;
      } else {
        setAuthState((prev) => ({ ...prev, loading: false, authenticated: false, user: null, isSuperAdmin: false }));
        return false;
      }
    } catch {
      setAuthState((prev) => ({ ...prev, loading: false }));
      return false;
    }
  }, [isOnline]);

  useEffect(() => {
    const unsub = subscribeAuth(() => {
      refreshAuthMe();
    });
    return unsub;
  }, [refreshAuthMe]);

  const refreshOfflineStats = useCallback(async () => {
    try {
      const stats = await getOfflineStorageStats();
      setOfflineCardsCount(stats.cardsCount);
    } catch {
      // ignore IndexedDB errors
    }
  }, []);

  const loadCourses = useCallback(async () => {
    if (isOnline) {
      const slowTimer = window.setTimeout(() => {
        setServerWaking(true);
      }, 3500);
      try {
        const res = await apiFetch('/api/courses', { retries: 3 });
        window.clearTimeout(slowTimer);
        setServerWaking(false);
        if (res.ok) {
          const data = await res.json();
          setTopics(data.topics ?? []);
          setServerIssue(false);
          return;
        }
        setServerIssue(true);
      } catch {
        window.clearTimeout(slowTimer);
        setServerWaking(false);
        setServerIssue(true);
        // fallback to IndexedDB
      }
    }
    try {
      const cached = await getOfflineTopics();
      if (cached.length > 0) setTopics(cached);
    } catch {
      // ignore storage failure
    }
  }, [isOnline]);

  const loadRoomsAndLeaderboard = useCallback(async () => {
    if (!isOnline) return;
    try {
      const [roomsRes, lbRes] = await Promise.all([
        apiFetch('/api/rooms', { skipAuth: true }),
        apiFetch('/api/leaderboard', { skipAuth: true }),
      ]);
      if (roomsRes.ok) {
        const rd = await roomsRes.json();
        setPublicRooms(rd.rooms ?? []);
      }
      if (lbRes.ok) {
        const ld = await lbRes.json();
        setLeaderboard(ld.leaderboard ?? []);
      }
    } catch {
      // ignore when offline
    }
  }, [isOnline]);

  const checkActiveMatch = useCallback(
    async (allowAutoRejoin = false) => {
      if (!isOnline) return;
      try {
        const savedLocal = loadSavedActiveMatch();
        const savedGuest = await getGuestSession();
        const effectiveGuestToken = savedLocal?.guestToken ?? savedGuest?.guestToken ?? null;
        const tabActiveCode = getTabActiveGameCode();

        const headers: Record<string, string> = {};
        if (effectiveGuestToken) headers['x-guest-token'] = effectiveGuestToken;

        let verified: ActiveMatchResumeInfo | null = null;

        // 1. Check authoritative server active-match endpoint (works for signed-in users across devices + guests with token)
        const activeRes = await apiFetch('/api/rooms/active', { headers });
        if (activeRes.ok) {
          const data = await activeRes.json();
          if (data.activeMatch) {
            verified = {
              ...data.activeMatch,
              guestToken: data.activeMatch.guestToken ?? effectiveGuestToken,
            };
          }
        }

        // 2. Fallback verification against specifically saved local room code if needed
        if (!verified && savedLocal) {
          const snapHeaders: Record<string, string> = {
            'x-participant-key': savedLocal.participantKey,
          };
          if (savedLocal.guestToken) snapHeaders['x-guest-token'] = savedLocal.guestToken;
          const snapRes = await apiFetch(`/api/rooms/${encodeURIComponent(savedLocal.code)}`, {
            headers: snapHeaders,
          });
          if (snapRes.ok) {
            const snap = await snapRes.json();
            if (snap.room && snap.room.status !== 'finished' && !snap.game?.isViewerRemoved) {
              verified = {
                code: snap.room.code,
                name: snap.room.name,
                status: snap.room.status,
                participantKey: savedLocal.participantKey,
                guestToken: savedLocal.guestToken,
                isHost: Boolean(snap.isHost || savedLocal.isHost),
                hostDisplayName: snap.room.hostDisplayName,
                participantCount: Array.isArray(snap.game?.participants) ? snap.game.participants.length : 1,
                currentQuestionNumber: Number(snap.game?.currentQuestionNumber ?? 0),
                pausedByHostDisconnect: Boolean(snap.game?.pausedByHostDisconnect),
                hostDisconnectDeadlineMs: snap.game?.hostDisconnectDeadlineMs ?? null,
              };
            }
          }
        }

        if (verified) {
          saveActiveMatch({
            code: verified.code,
            name: verified.name,
            participantKey: verified.participantKey,
            guestToken: verified.guestToken,
            isHost: verified.isHost,
            hostDisplayName: verified.hostDisplayName,
            savedAt: Date.now(),
          });
          setActiveMatch(verified);

          // Automatically jump back into the match if this tab just refreshed while playing
          if (allowAutoRejoin && tabActiveCode && tabActiveCode === verified.code) {
            setResumeRequest(verified);
            setActiveTab('play');
          }
        } else {
          if (savedLocal) {
            clearSavedActiveMatch();
          }
          setActiveMatch(null);
        }
      } catch {
        // ignore transient errors
      }
    },
    [isOnline]
  );

  useEffect(() => {
    loadCourses();
    loadRoomsAndLeaderboard();
    refreshOfflineStats();
  }, [loadCourses, loadRoomsAndLeaderboard, refreshOfflineStats, authState.authenticated]);

  useEffect(() => {
    if (authState.loading) return;
    void checkActiveMatch(true);
  }, [authState.loading, authState.authenticated, checkActiveMatch]);

  useEffect(() => {
    if (activeTab === 'home' && !authState.loading) {
      void checkActiveMatch(false);
    }
  }, [activeTab, authState.loading, checkActiveMatch]);

  const handleResumeMatch = useCallback((match: ActiveMatchResumeInfo) => {
    markTabInActiveGame(match.code);
    setResumeRequest(match);
    setActiveTab('play');
    safeScrollToTop();
  }, []);

  const handleLeaveActiveMatch = useCallback(
    async (match: ActiveMatchResumeInfo) => {
      try {
        const headers: Record<string, string> = {};
        if (match.guestToken) headers['x-guest-token'] = match.guestToken;
        await apiFetch(`/api/rooms/${encodeURIComponent(match.code)}/leave`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ guestToken: match.guestToken ?? undefined }),
        });
      } catch {
        // clear locally even if room already ended
      } finally {
        clearSavedActiveMatch();
        setActiveMatch(null);
        setResumeRequest(null);
        void loadRoomsAndLeaderboard();
        notify(match.isHost ? `Ended game "${match.name}".` : `Left game "${match.name}".`, 'info');
      }
    },
    [loadRoomsAndLeaderboard, notify]
  );

  const handleDownloadOfflineAll = useCallback(async () => {
    if (!isOnline) {
      notify('Connect to the internet to download study decks for offline use.', 'error');
      return;
    }
    try {
      const res = await apiFetch('/api/flashcards/offline-bundle');
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Failed to download offline bundle.', 'error');
        return;
      }
      await saveOfflineBundle(data.topics ?? [], data.cards ?? []);
      await refreshOfflineStats();
      notify(
        `Saved ${data.cards?.length ?? 0} CSC 103 flashcards & CBT questions for offline study.`,
        'success'
      );
    } catch {
      notify('Offline download failed. Please try again.', 'error');
    }
  }, [isOnline, notify, refreshOfflineStats]);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      const synced = await refreshAuthMe();
      if (synced) {
        notify('Signed in with Google!', 'success');
      } else {
        notify(
          'Google authenticated, but the server could not save your session. Check that your PostgreSQL database is connected.',
          'error'
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error ?? '');
      if (msg.includes('popup-closed-by-user')) {
        return;
      }
      if (msg.includes('unauthorized-domain')) {
        notify(
          'This domain is not authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
          'error'
        );
      } else if (msg.includes('popup-blocked')) {
        notify('Sign-in popup was blocked by your browser. Please allow popups and try again.', 'error');
      } else {
        notify('Could not complete Google Sign-In. Please allow popups and try again.', 'error');
      }
    }
  }, [refreshAuthMe, notify]);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    setAuthState({
      loading: false,
      authenticated: false,
      user: null,
      isSuperAdmin: false,
      emailVerified: false,
      claimableGuestSessionsCount: 0,
    });
    if (activeTab === 'admin') setActiveTab('home');
    notify('Signed out.', 'info');
  }, [activeTab, notify]);

  const navItems: Array<{ id: PrimaryNavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'decks', label: 'Study Deck', icon: <BookOpen className="w-5 h-5" /> },
    { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="w-5 h-5" /> },
    { id: 'profile', label: 'Profile', icon: <User className="w-5 h-5" /> },
  ];

  const onSecondaryPage = !isPrimaryTab(activeTab);
  const showBottomNav = !onSecondaryPage && !isDeckStudyOpen;

  return (
    <div className="min-h-screen bg-[#F7F7FC] dark:bg-[#0E0E14] text-[#14141F] dark:text-[#F4F4F8] transition-colors flex flex-col">
      {/* Top Bar: Shows Return/Go Back button on secondary pages, or Brand + 4 Primary Nav Links on main pages */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-[#12121B]/95 border-b border-black/8 dark:border-white/8 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Top Back Button on Secondary Pages, Brand Wordmark on Primary Pages */}
          {onSecondaryPage ? (
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleGoBack}
                className="min-h-[40px] px-3.5 rounded-xl bg-black/5 dark:bg-white/8 hover:bg-black/10 dark:hover:bg-white/12 text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <span className="font-display font-bold text-sm sm:text-base text-[#14141F] dark:text-white truncate">
                {SECONDARY_PAGE_TITLES[activeTab]}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <CourseEmblemSvg className="w-8 h-8" />
              <span className="font-display font-extrabold text-base sm:text-lg tracking-tight text-[#14141F] dark:text-white whitespace-nowrap">
                CSC 103 Study
              </span>
            </button>
          )}

          {/* Center: 4 Primary Navigation Links on Desktop (only on primary pages) */}
          {!onSecondaryPage && (
            <nav className="hidden md:flex items-center gap-1" aria-label="Main navigation">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#7C5CFF]/15 text-[#7C5CFF]'
                        : 'text-zinc-600 dark:text-zinc-300 hover:text-[#14141F] dark:hover:text-white hover:bg-black/4 dark:hover:bg-white/6'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              {authState.isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => navigateTo('admin')}
                  className="min-h-[40px] px-3.5 rounded-xl text-sm font-semibold whitespace-nowrap inline-flex items-center gap-1.5 text-[#EA580C] dark:text-[#FF7A45] hover:bg-[#FF7A45]/10 transition-colors cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Admin</span>
                </button>
              )}
            </nav>
          )}

          {/* Right: Theme Switch + Auth CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-black/5 dark:bg-white/8 hover:bg-black/10 dark:hover:bg-white/12 flex items-center justify-center text-[#14141F] dark:text-white cursor-pointer transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#FACC15]" />
              ) : (
                <Moon className="w-4 h-4 text-[#7C5CFF]" />
              )}
            </button>

            {authState.authenticated && authState.user ? (
              <button
                type="button"
                onClick={() => navigateTo('profile')}
                className="min-h-[40px] pl-1.5 pr-3 rounded-xl bg-black/5 dark:bg-white/8 hover:bg-black/10 dark:hover:bg-white/12 inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#14141F] dark:text-white cursor-pointer"
              >
                {authState.user.avatarUrl ? (
                  <img
                    src={authState.user.avatarUrl}
                    alt={authState.user.displayName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-lg object-cover"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-lg bg-[#7C5CFF] text-white flex items-center justify-center text-xs font-bold">
                    {authState.user.displayName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {authState.user.displayName.split(' ')[0]}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                disabled={!isOnline}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Conditional Non-Intrusive Status / PWA Banners */}
      {!isOnline && (
        <div className="bg-[#FF7A45]/15 border-b border-[#FF7A45]/30 px-4 py-2 text-center text-xs font-medium text-[#C2410C] dark:text-[#FDBA74] flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            You are offline — downloaded Study Decks and Individual CBT work locally. Live Multiplayer & Group CBT require internet.
          </span>
        </div>
      )}

      {isOnline && serverWaking && !serverIssue && (
        <div className="bg-[#7C5CFF]/15 border-b border-[#7C5CFF]/30 px-4 py-2 text-center text-xs font-medium text-[#5B3DF5] dark:text-[#C7B8FF] flex items-center justify-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Connecting to CSC 103 server — waking up cloud instance, please wait a few seconds…</span>
        </div>
      )}

      {isOnline && serverIssue && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-center text-xs font-medium text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-center gap-2">
          <span>
            Having trouble reaching the CSC 103 server (server may be waking up or blocked by your mobile network) — downloaded offline study decks still work.
          </span>
          <button
            type="button"
            onClick={() => {
              setServerIssue(false);
              void loadCourses();
              void loadRoomsAndLeaderboard();
              void refreshAuthMe();
            }}
            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {pwa.updateAvailable && (
        <div className="bg-[#7C5CFF] text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-3">
          <span>A newer version of CSC 103 Study is ready.</span>
          <button
            type="button"
            onClick={pwa.applyUpdate}
            className="px-3 py-1 rounded-lg bg-white text-[#7C5CFF] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Update Now
          </button>
        </div>
      )}

      {/* Main Content Container */}
      <main
        className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 ${
          showBottomNav ? 'pb-24 md:pb-10' : 'pb-10'
        }`}
      >
        {activeTab === 'home' && (
          <HomeView
            topics={topics}
            publicRooms={publicRooms}
            offlineCardsCount={offlineCardsCount}
            activeMatch={activeMatch}
            onNavigate={navigateTo}
            onOpenFlashcardChoice={() => setFlashcardChoiceOpen(true)}
            onQuickJoinCode={(code) => {
              setInitialRoomCode(code);
              navigateTo('play');
            }}
            onResumeMatch={handleResumeMatch}
            onLeaveActiveMatch={handleLeaveActiveMatch}
          />
        )}

        {activeTab === 'decks' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Study Decks...
              </div>
            }
          >
            <FlashcardsView
              key="decks-view"
              viewMode="decks"
              isOnline={isOnline}
              authState={authState}
              topics={topics}
              initialDeckTopicId={initialDeckTopicId}
              onClearInitialDeck={() => setInitialDeckTopicId(null)}
              onDeckOpenChange={setIsDeckStudyOpen}
              onRefreshCourses={() => {
                loadCourses();
                refreshOfflineStats();
              }}
              onOfflineChange={refreshOfflineStats}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'saved' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Saved Practice...
              </div>
            }
          >
            <FlashcardsView
              key="saved-view"
              viewMode="saved"
              isOnline={isOnline}
              authState={authState}
              topics={topics}
              initialDeckTopicId={null}
              onClearInitialDeck={() => {}}
              onDeckOpenChange={setIsDeckStudyOpen}
              onRefreshCourses={() => {
                loadCourses();
                refreshOfflineStats();
              }}
              onOfflineChange={refreshOfflineStats}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'leaderboard' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Leaderboard...
              </div>
            }
          >
            <LeaderboardView
              isOnline={isOnline}
              leaderboard={leaderboard}
              onRefresh={loadRoomsAndLeaderboard}
              onNavigate={navigateTo}
            />
          </Suspense>
        )}

        {activeTab === 'play' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Multiplayer Arena...
              </div>
            }
          >
            <PlayView
              theme={theme}
              isOnline={isOnline}
              authState={authState}
              topics={topics}
              publicRooms={publicRooms}
              initialRoomCode={initialRoomCode}
              resumeMatch={resumeRequest}
              onClearResumeMatch={() => setResumeRequest(null)}
              onActiveMatchChange={() => {
                void checkActiveMatch(false);
              }}
              onRefreshRooms={loadRoomsAndLeaderboard}
              onSignIn={handleSignIn}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'cbt' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading CBT Exam Engine...
              </div>
            }
          >
            <CbtView
              isOnline={isOnline}
              authState={authState}
              topics={topics}
              initialGroupCode={initialCbtCode}
              onClearInitialGroupCode={() => setInitialCbtCode(null)}
              onSignIn={handleSignIn}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'profile' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Profile...
              </div>
            }
          >
            <ProfileView
              theme={theme}
              isOnline={isOnline}
              authState={authState}
              pwaInstallable={pwa.isInstallable}
              pwaInstalled={pwa.isInstalled}
              isIOS={pwa.isIOS}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              onRefreshAuth={async () => {
                await refreshAuthMe();
              }}
              onDownloadOfflineAll={handleDownloadOfflineAll}
              onInstallPWA={pwa.install}
              onNavigate={navigateTo}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'admin' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Loading Super-Admin Console...
              </div>
            }
          >
            <AdminView
              isOnline={isOnline}
              authState={authState}
              topics={topics}
              onRefreshCourses={loadCourses}
              onNotify={notify}
            />
          </Suspense>
        )}
      </main>

      {/* Mobile Bottom Tab Bar — ONLY on the 4 Primary Pages (Home, Study Deck, Leaderboard, Profile) */}
      {showBottomNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-[#12121B]/95 border-t border-black/8 dark:border-white/8 backdrop-blur-md px-2 grid grid-cols-4 items-center"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#7C5CFF]' : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className={`fixed ${showBottomNav ? 'bottom-20 md:bottom-6' : 'bottom-6'} right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium shadow-xl border flex items-start justify-between gap-2 ${
                toast.tone === 'error'
                  ? 'bg-red-600 text-white border-red-400/40'
                  : toast.tone === 'success'
                    ? 'bg-[#16A34A] text-white border-emerald-400/40'
                    : 'bg-[#171721] text-white border-white/15'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                aria-label="Dismiss message"
                className="opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Home "Flashcard Game" Choice Modal */}
      <FlashcardChoiceModal
        open={flashcardChoiceOpen}
        onClose={() => setFlashcardChoiceOpen(false)}
        onStudyPersonally={() => {
          setFlashcardChoiceOpen(false);
          navigateTo('decks');
        }}
        onPlayMultiplayer={() => {
          setFlashcardChoiceOpen(false);
          navigateTo('play');
        }}
      />

      {/* First-Visit Google Sign-In Welcome Modal */}
      <WelcomeSignInModal
        open={!authState.loading && !authState.authenticated && !welcomeDismissed}
        isOnline={isOnline}
        onSignIn={handleSignIn}
        onClose={handleCloseWelcome}
      />

      {/* Signed-In PWA Install Modal (Shows on refresh unless installed or user clicked "Don't want to install") */}
      <InstallAppModal
        open={
          !authState.loading &&
          authState.authenticated &&
          !pwa.isInstalled &&
          !installOptOut &&
          !installDismissedSession
        }
        isInstallable={pwa.isInstallable}
        isIOS={pwa.isIOS}
        onInstall={pwa.install}
        onDismissSession={() => setInstallDismissedSession(true)}
        onNeverAskAgain={handleNeverAskInstall}
      />
    </div>
  );
}

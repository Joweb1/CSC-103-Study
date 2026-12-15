import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cloud,
  Download,
  HardDrive,
  LogIn,
  LogOut,
  Moon,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  clearDownloadedStudyMaterials,
  getGuestSession,
  getOfflineAwards,
  getOfflineCbtResults,
  getOfflineGameHistory,
  getOfflineStorageStats,
  type GuestSessionInfo,
} from '../lib/offlineDb';
import type { AuthState, AwardRecord, MainTab, OfflineCbtResult, OfflineGameResult } from '../types';
import { MedalIllustrationSvg } from './Illustrations';

interface ProfileViewProps {
  theme: 'dark' | 'light';
  isOnline: boolean;
  authState: AuthState;
  pwaInstallable: boolean;
  pwaInstalled: boolean;
  isIOS: boolean;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRefreshAuth: () => Promise<void>;
  onDownloadOfflineAll: () => Promise<void>;
  onInstallPWA: () => Promise<boolean>;
  onNavigate: (tab: MainTab) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

interface RemoteProfileSummary {
  mode: 'account' | 'guest' | 'anonymous';
  profile: { displayName: string; avatarUrl: string | null; role: string } | null;
  stats: {
    gamesPlayed: number;
    gamesWon: number;
    cbtCompleted: number;
    avgCbtScore: number;
    awardsCount: number;
    savedFlashcardsCount: number;
  };
  recentGames: Array<{
    roomId: number;
    score: number;
    correctAnswers: number;
    wrongAttempts: number;
    joinedAt: string;
    roomName: string;
    roomCode: string;
    roomStatus: string;
  }>;
  recentCbt: Array<{
    id: number;
    score: number;
    totalQuestions: number;
    percentage: number;
    submittedAt: string;
    title: string;
    mode: string;
  }>;
  awards: AwardRecord[];
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  theme,
  isOnline,
  authState,
  pwaInstallable,
  pwaInstalled,
  isIOS,
  onToggleTheme,
  onSignIn,
  onSignOut,
  onRefreshAuth,
  onDownloadOfflineAll,
  onInstallPWA,
  onNavigate,
  onNotify,
}) => {
  const [remoteSummary, setRemoteSummary] = useState<RemoteProfileSummary | null>(null);
  const [guestInfo, setGuestInfo] = useState<GuestSessionInfo | null>(null);
  const [localStats, setLocalStats] = useState({
    topicsCount: 0,
    cardsCount: 0,
    cbtCount: 0,
    gamesCount: 0,
    awardsCount: 0,
    collectionsCount: 0,
    pendingCount: 0,
  });
  const [localCbt, setLocalCbt] = useState<OfflineCbtResult[]>([]);
  const [localGames, setLocalGames] = useState<OfflineGameResult[]>([]);
  const [localAwards, setLocalAwards] = useState<AwardRecord[]>([]);
  const [claimingGuest, setClaimingGuest] = useState(false);
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const loadProfileData = useCallback(async () => {
    const [gInfo, storageStats, cbtRows, gameRows, awardRows] = await Promise.all([
      getGuestSession(),
      getOfflineStorageStats(),
      getOfflineCbtResults(),
      getOfflineGameHistory(),
      getOfflineAwards(),
    ]);
    setGuestInfo(gInfo);
    setLocalStats(storageStats);
    setLocalCbt(cbtRows);
    setLocalGames(gameRows);
    setLocalAwards(awardRows);

    if (isOnline) {
      try {
        const headers: Record<string, string> = {};
        if (!authState.authenticated && gInfo?.guestToken) {
          headers['x-guest-token'] = gInfo.guestToken;
        }
        const res = await apiFetch('/api/profile/summary', { headers });
        if (res.ok) {
          const data = await res.json();
          setRemoteSummary(data);
        }
      } catch {
        // Fallback smoothly to local data
      }
    }
  }, [isOnline, authState.authenticated]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  const handleClaimGuestProgress = async () => {
    setClaimingGuest(true);
    try {
      const res = await apiFetch('/api/profile/claim-guest', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Could not claim guest progress.', 'error');
        return;
      }
      onNotify(data.message || 'Guest records claimed!', 'success');
      await onRefreshAuth();
      await loadProfileData();
    } catch {
      onNotify('Network error claiming guest progress.', 'error');
    } finally {
      setClaimingGuest(false);
    }
  };

  const handleDownloadOffline = async () => {
    setDownloadingOffline(true);
    try {
      await onDownloadOfflineAll();
      await loadProfileData();
    } finally {
      setDownloadingOffline(false);
    }
  };

  const handleClearOfflineMaterials = async () => {
    await clearDownloadedStudyMaterials();
    setConfirmClearOpen(false);
    await loadProfileData();
    onNotify('Downloaded study decks cleared from this device. Your scores and awards remain intact.', 'info');
  };

  // Merge cloud + local awards without duplicates
  const mergedAwards: AwardRecord[] = [];
  const seenAwardKeys = new Set<string>();
  for (const a of [...(remoteSummary?.awards ?? []), ...localAwards]) {
    const key = `${a.awardCode}_${a.sourceId ?? 'local'}`;
    if (!seenAwardKeys.has(key)) {
      seenAwardKeys.add(key);
      mergedAwards.push(a);
    }
  }

  const displayName =
    authState.user?.displayName ||
    remoteSummary?.profile?.displayName ||
    guestInfo?.displayName ||
    'CSC 103 Student';

  const gamesPlayed = Math.max(remoteSummary?.stats.gamesPlayed ?? 0, localGames.length);
  const gamesWon = remoteSummary?.stats.gamesWon ?? localGames.filter((g) => g.rank === 1).length;
  const cbtCompleted = Math.max(remoteSummary?.stats.cbtCompleted ?? 0, localCbt.length);
  const avgCbtScore =
    remoteSummary?.stats.cbtCompleted
      ? remoteSummary.stats.avgCbtScore
      : localCbt.length > 0
        ? Math.round(localCbt.reduce((s, r) => s + r.percentage, 0) / localCbt.length)
        : 0;

  return (
    <div className="space-y-6 pb-8 max-w-5xl mx-auto">
      {/* Top Identity & Actions Card */}
      <section className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4 min-w-0">
          {authState.user?.avatarUrl ? (
            <img
              src={authState.user.avatarUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-black/10 dark:border-white/10 shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-[#7C5CFF]/15 text-[#7C5CFF] font-display font-extrabold text-2xl flex items-center justify-center shrink-0">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#7C5CFF]">
              {authState.authenticated
                ? authState.isSuperAdmin
                  ? 'Registered Student · Super-Admin'
                  : 'Registered Google Account · Cloud Synced'
                : guestInfo
                  ? 'Guest Session · Device Stored'
                  : 'Local Study Profile'}
            </p>
            <h1 className="font-display font-extrabold text-2xl text-[#14141F] dark:text-white truncate">
              {displayName}
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed mt-0.5">
              {authState.user?.email
                ? authState.user.email
                : guestInfo?.email
                  ? `Guest email: ${guestInfo.email}`
                  : 'Sign in with Google to host games, create Group CBT, and sync across devices.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] px-4 rounded-xl bg-black/5 dark:bg-white/8 text-xs sm:text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-[#FACC15]" /> : <Moon className="w-4 h-4 text-[#7C5CFF]" />}
            <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>

          {authState.isSuperAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="min-h-[44px] px-4 rounded-xl bg-[#FF7A45]/15 text-[#EA580C] dark:text-[#FF7A45] border border-[#FF7A45]/30 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Shield className="w-4 h-4" />
              <span>Admin Dashboard</span>
            </button>
          )}

          {authState.authenticated ? (
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 rounded-xl bg-black/5 dark:bg-white/8 hover:bg-red-500/15 hover:text-red-500 text-xs sm:text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={!isOnline}
              className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </section>

      {/* Claim Guest Progress Banner (only when verified signed-in email matches unclaimed guest sessions) */}
      {authState.authenticated && authState.claimableGuestSessionsCount > 0 && (
        <section className="rounded-3xl bg-[#7C5CFF]/12 border border-[#7C5CFF]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-[#7C5CFF] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                Claim {authState.claimableGuestSessionsCount} previous guest session
                {authState.claimableGuestSessionsCount === 1 ? '' : 's'}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-0.5">
                We found earlier guest games, CBT scores, and awards matching your verified Google email. Transfer them permanently to your account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClaimGuestProgress}
            disabled={claimingGuest}
            className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs sm:text-sm font-semibold shrink-0 cursor-pointer disabled:opacity-50"
          >
            {claimingGuest ? 'Transferring...' : 'Claim Guest Progress'}
          </button>
        </section>
      )}

      {/* Key Stats Row */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Matches Played</p>
          <p className="font-mono-num text-2xl font-extrabold text-[#14141F] dark:text-white mt-1">{gamesPlayed}</p>
          <p className="text-xs text-[#22C55E] mt-1 font-medium">{gamesWon} won</p>
        </div>
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">CBT Completed</p>
          <p className="font-mono-num text-2xl font-extrabold text-[#14141F] dark:text-white mt-1">{cbtCompleted}</p>
          <p className="text-xs text-[#38BDF8] mt-1 font-medium">Avg {avgCbtScore}%</p>
        </div>
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Earned Awards</p>
          <p className="font-mono-num text-2xl font-extrabold text-[#7C5CFF] mt-1">{mergedAwards.length}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Medals & titles</p>
        </div>
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Saved Offline</p>
          <p className="font-mono-num text-2xl font-extrabold text-[#14141F] dark:text-white mt-1">
            {localStats.cardsCount}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{localStats.topicsCount} decks cached</p>
        </div>
      </section>

      {/* Awards & Medals Showcase */}
      <section className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-[#FACC15] shrink-0" />
            <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
              Awards & Medals
            </h2>
          </div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Earned from real match & CBT performance</span>
        </div>

        {mergedAwards.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400 py-3">
            No medals earned yet. Finish a multiplayer flashcard match or complete CSC 103 CBT tests to unlock Champion, Sharp Mind, Question Master, Comeback Player, and Consistent Learner awards.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {mergedAwards.map((award, idx) => (
              <div
                key={`${award.awardCode}-${idx}`}
                className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/6 dark:border-white/8 p-4 flex items-center gap-3.5"
              >
                <MedalIllustrationSvg tier={award.tier} className="w-12 h-12 shrink-0" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-sm text-[#14141F] dark:text-white truncate">
                    {award.title}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                    {award.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Storage Distinction & PWA Install */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Offline Storage Manager */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-[#38BDF8]" />
            <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
              Device Offline Storage
            </h2>
          </div>

          <div className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 space-y-1.5">
            <p className="flex items-center justify-between">
              <span>Cached CSC 103 Decks</span>
              <span className="font-mono-num font-semibold">{localStats.topicsCount}</span>
            </p>
            <p className="flex items-center justify-between">
              <span>Cached Flashcards & CBT Questions</span>
              <span className="font-mono-num font-semibold">{localStats.cardsCount}</span>
            </p>
            <p className="flex items-center justify-between">
              <span>Personal Collections on Device</span>
              <span className="font-mono-num font-semibold">{localStats.collectionsCount}</span>
            </p>
            <p className="flex items-center justify-between">
              <span>Device CBT Results</span>
              <span className="font-mono-num font-semibold">{localStats.cbtCount}</span>
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] p-3 text-xs text-zinc-500 dark:text-zinc-400">
            <Cloud className="w-4 h-4 text-[#7C5CFF] shrink-0 mt-0.5" />
            <span>
              {authState.authenticated
                ? 'Signed-in progress syncs to PostgreSQL automatically. Downloaded study materials stay stored locally in IndexedDB for offline revision.'
                : 'Without Google Sign-In, study materials and offline CBT scores stay on this device only.'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadOffline}
              disabled={!isOnline || downloadingOffline}
              className="min-h-[42px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingOffline ? 'Downloading...' : 'Download All Decks Offline'}</span>
            </button>

            {localStats.cardsCount > 0 && !confirmClearOpen && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-[42px] px-3.5 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-zinc-600 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Downloaded</span>
              </button>
            )}
          </div>

          {confirmClearOpen && (
            <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-red-600 dark:text-red-300">Remove cached offline decks?</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1E1E2C] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleClearOfflineMaterials}
                  className="px-2.5 py-1.5 rounded-lg bg-red-500 text-white font-semibold cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* PWA Install & App Status */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-[#22C55E]" />
            <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
              Install CSC 103 Study App
            </h2>
          </div>

          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
            Install CSC 103 Study directly to your phone home screen for instant launch, full-screen flashcards, and offline exam revision with zero app store download.
          </p>

          {pwaInstalled ? (
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Installed in standalone app mode</span>
            </div>
          ) : pwaInstallable ? (
            <button
              type="button"
              onClick={async () => {
                const ok = await onInstallPWA();
                if (ok) onNotify('CSC 103 Study installed!', 'success');
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Install App Now</span>
            </button>
          ) : isIOS ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="min-h-[42px] px-4 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] text-xs font-semibold cursor-pointer"
              >
                {showIOSGuide ? 'Hide iOS Safari Steps' : 'How to Install on iPhone / iPad'}
              </button>
              {showIOSGuide && (
                <ol className="text-xs text-zinc-600 dark:text-zinc-300 space-y-1 bg-[#F6F6FB] dark:bg-[#101017] p-3.5 rounded-2xl">
                  <li>1. Tap the <strong>Share</strong> icon in Safari&apos;s bottom toolbar.</li>
                  <li>2. Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>3. Tap <strong>Add</strong> to launch CSC 103 Study like a native app.</li>
                </ol>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Use your browser&apos;s <strong>Install app</strong> or <strong>Add to Home Screen</strong> option in the address bar menu to install this PWA.
            </p>
          )}
        </div>
      </section>

      {/* Recent History (Games & CBT) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-3">
          <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
            Recent CBT History
          </h2>
          {(remoteSummary?.recentCbt?.length ?? 0) === 0 && localCbt.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">No CBT attempts recorded yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {(remoteSummary?.recentCbt?.length ? remoteSummary.recentCbt : localCbt.map((c) => ({
                id: c.id,
                title: c.title,
                score: c.score,
                totalQuestions: c.totalQuestions,
                percentage: c.percentage,
                mode: c.mode,
              }))).slice(0, 6).map((item) => (
                <li
                  key={String(item.id)}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#14141F] dark:text-white truncate">{item.title}</p>
                    <p className="text-zinc-500 dark:text-zinc-400 capitalize">{item.mode} CBT</p>
                  </div>
                  <span className="font-mono-num font-bold text-[#7C5CFF] shrink-0">
                    {item.score}/{item.totalQuestions} ({item.percentage}%)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-3">
          <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
            Recent Multiplayer Games
          </h2>
          {(remoteSummary?.recentGames?.length ?? 0) === 0 && localGames.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">No multiplayer matches recorded yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {(remoteSummary?.recentGames?.length
                ? remoteSummary.recentGames.map((g, idx) => ({
                    id: `${g.roomCode}_${idx}`,
                    title: g.roomName,
                    code: g.roomCode,
                    score: g.score,
                    correct: g.correctAnswers,
                  }))
                : localGames.map((g) => ({
                    id: g.id,
                    title: g.roomName,
                    code: g.roomCode,
                    score: g.score,
                    correct: g.correctAnswers,
                  }))
              )
                .slice(0, 6)
                .map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#14141F] dark:text-white truncate">{item.title}</p>
                      <p className="text-zinc-500 dark:text-zinc-400 font-mono-num">Game {item.code}</p>
                    </div>
                    <span className="font-mono-num font-bold text-[#22C55E] shrink-0">
                      {item.score} pts · {item.correct} correct
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

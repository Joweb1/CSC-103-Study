import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Trophy,
  Unlock,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { buildWhatsAppShareUrl, getShareBaseUrl } from '../lib/whatsappShare';
import { safeCopyToClipboard, safeStorageGet, safeStorageRemove, safeStorageSet } from '../lib/browserCompat';
import {
  getGuestSession,
  getOfflineCards,
  saveGuestSession,
  saveOfflineCbtResult,
} from '../lib/offlineDb';
import {
  gradeCbtSubmission,
  type CbtGradeResult,
  type CbtQuestionForGrading,
  type GroupCbtLeaderboardEntry,
} from '../engine/cbtRules';
import type { AuthState, CourseTopic } from '../types';
import { EmptyStateSvg, WhatsAppIconSvg } from './Illustrations';
import { GenerationLoaderOverlay } from './GenerationLoaderOverlay';

interface CbtViewProps {
  isOnline: boolean;
  authState: AuthState;
  topics: CourseTopic[];
  initialGroupCode?: string | null;
  onClearInitialGroupCode: () => void;
  onSignIn: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

interface ActiveCbtQuestion {
  id: number;
  topicId: number;
  topicTitle: string;
  lectureRef: string;
  difficulty: string;
  questionText: string;
  options: string[];
}

interface GroupSessionMeta {
  id: number;
  code: string;
  title: string;
  hostDisplayName: string;
  questionCount: number;
  durationMinutes: number;
  maxParticipants?: number;
  status: string;
  resultsReleased: boolean;
  hasPin?: boolean;
  isHost?: boolean;
}

interface ReleasedSolution {
  id: number;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

type RankedEntry = GroupCbtLeaderboardEntry & { rank: number };

const DRAFT_STORAGE_PREFIX = 'csc103_cbt_draft_';

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CbtView: React.FC<CbtViewProps> = ({
  isOnline,
  authState,
  topics,
  initialGroupCode,
  onClearInitialGroupCode,
  onSignIn,
  onNotify,
}) => {
  const [modeTab, setModeTab] = useState<'individual' | 'group'>('individual');

  // Individual CBT setup state
  const [questionCount, setQuestionCount] = useState<10 | 20 | 30 | 50>(20);
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);
  const [difficulty, setDifficulty] = useState<'all' | 'easy' | 'medium' | 'hard'>('all');
  const [timed, setTimed] = useState(true);
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [startingExam, setStartingExam] = useState(false);

  // Active exam state (shared structure for Individual and Group)
  const [examPhase, setExamPhase] = useState<'setup' | 'taking' | 'results'>('setup');
  const [activeMode, setActiveMode] = useState<'individual' | 'group'>('individual');
  const [examTitle, setExamTitle] = useState('');
  const [individualSessionId, setIndividualSessionId] = useState<number | null>(null);
  const [isOfflineExam, setIsOfflineExam] = useState(false);
  const [offlineGradingBank, setOfflineGradingBank] = useState<CbtQuestionForGrading[]>([]);
  const [examQuestions, setExamQuestions] = useState<ActiveCbtQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number>(Date.now());
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);

  // Individual results state
  const [individualResult, setIndividualResult] = useState<CbtGradeResult | null>(null);

  // Group CBT state
  const [groupSessions, setGroupSessions] = useState<GroupSessionMeta[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState('CSC 103 Class Mock CBT');
  const [groupCount, setGroupCount] = useState<10 | 20 | 30 | 50>(20);
  const [groupDuration, setGroupDuration] = useState(20);
  const [groupMaxPlayers, setGroupMaxPlayers] = useState(50);
  const [groupTopicIds, setGroupTopicIds] = useState<number[]>([]);
  const [groupPin, setGroupPin] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Group join state
  const [joinCode, setJoinCode] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [joiningGroup, setJoiningGroup] = useState(false);

  // Active Group session state
  const [activeGroupSession, setActiveGroupSession] = useState<GroupSessionMeta | null>(null);
  const [activeSubmissionId, setActiveSubmissionId] = useState<number | null>(null);
  const [groupSummary, setGroupSummary] = useState<{
    score: number;
    totalQuestions: number;
    percentage: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    topicBreakdown: Array<{ topicId: number; topicTitle: string; correct: number; total: number; percentage: number }>;
  } | null>(null);
  const [groupLeaderboard, setGroupLeaderboard] = useState<RankedEntry[]>([]);
  const [releasedSolutions, setReleasedSolutions] = useState<ReleasedSolution[] | null>(null);
  const [releasingResults, setReleasingResults] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const autoSubmitTriggeredRef = useRef(false);

  // Hydrate saved guest session from IndexedDB
  useEffect(() => {
    getGuestSession().then((saved) => {
      if (saved) {
        setGuestName(saved.displayName);
        setGuestEmail(saved.email);
        setGuestToken(saved.guestToken);
      }
    });
  }, []);

  // Handle deep-linked ?cbt=CODE
  useEffect(() => {
    if (initialGroupCode) {
      setModeTab('group');
      setJoinCode(initialGroupCode.toUpperCase());
      onClearInitialGroupCode();
    }
  }, [initialGroupCode, onClearInitialGroupCode]);

  const fetchGroupSessions = useCallback(async () => {
    if (!isOnline) return;
    setLoadingGroups(true);
    try {
      const res = await apiFetch('/api/cbt/group');
      if (res.ok) {
        const data = await res.json();
        setGroupSessions(data.sessions ?? []);
      }
    } catch {
      // Quietly ignore when offline
    } finally {
      setLoadingGroups(false);
    }
  }, [isOnline]);

  useEffect(() => {
    if (modeTab === 'group' && examPhase === 'setup') {
      fetchGroupSessions();
    }
  }, [modeTab, examPhase, fetchGroupSessions]);

  const refreshActiveGroupDetails = useCallback(async (code: string) => {
    try {
      const res = await apiFetch(`/api/cbt/group/${encodeURIComponent(code)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.session) setActiveGroupSession(data.session);
      if (Array.isArray(data.leaderboard)) setGroupLeaderboard(data.leaderboard);
      if (Array.isArray(data.releasedSolutions)) setReleasedSolutions(data.releasedSolutions);
    } catch {
      // Ignore transient refresh failure
    }
  }, []);

  // Connect WebSocket for live Group CBT leaderboard & result release updates
  useEffect(() => {
    if (!activeGroupSession?.code || !isOnline || examPhase === 'setup') {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    if (typeof WebSocket === 'undefined') return;
    const code = activeGroupSession.code;
    let ws: WebSocket;
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    } catch {
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ type: 'subscribe', channelType: 'cbt', code }));
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      // degrade quietly; polling/manual refresh still works
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'cbt:update' || msg.type === 'cbt:released') {
          if (Array.isArray(msg.leaderboard)) {
            setGroupLeaderboard(msg.leaderboard);
          }
          if (msg.resultsReleased) {
            setActiveGroupSession((prev) =>
              prev ? { ...prev, status: 'closed', resultsReleased: true } : prev
            );
            refreshActiveGroupDetails(code);
            onNotify('The host has closed the test and released full answers & explanations!', 'success');
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [activeGroupSession?.code, isOnline, examPhase, refreshActiveGroupDetails, onNotify]);

  // Persist draft answers locally while taking an exam so brief drops never erase progress
  useEffect(() => {
    if (examPhase !== 'taking') return;
    const draftKey =
      activeMode === 'group' && activeGroupSession
        ? `${DRAFT_STORAGE_PREFIX}group_${activeGroupSession.code}`
        : individualSessionId
          ? `${DRAFT_STORAGE_PREFIX}ind_${individualSessionId}`
          : null;
    if (!draftKey) return;
    safeStorageSet('local', draftKey, JSON.stringify(answers));
  }, [answers, examPhase, activeMode, activeGroupSession, individualSessionId]);

  const toggleTopicId = (id: number, isGroup: boolean) => {
    if (isGroup) {
      setGroupTopicIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    } else {
      setSelectedTopicIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  };

  const handleStartIndividual = async () => {
    setStartingExam(true);
    autoSubmitTriggeredRef.current = false;
    try {
      if (isOnline) {
        const res = await apiFetch('/api/cbt/individual/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            topicIds: selectedTopicIds,
            difficulty,
            questionCount,
            timed,
            durationMinutes,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          onNotify(data.error || 'Could not start CBT exam.', 'error');
          return;
        }
        setActiveMode('individual');
        setIsOfflineExam(false);
        setIndividualSessionId(data.session.id);
        setExamTitle(data.session.title);
        setExamQuestions(data.questions ?? []);
        setAnswers({});
        setCurrentIndex(0);
        setIndividualResult(null);
        setStartedAtMs(Date.now());
        setRemainingSeconds(timed && data.session.durationMinutes > 0 ? data.session.durationMinutes * 60 : null);
        setConfirmSubmitOpen(false);
        setExamPhase('taking');
      } else {
        // Offline Individual CBT using IndexedDB downloaded cards
        const cachedCards = await getOfflineCards();
        const filtered = cachedCards.filter((c) => {
          const matchesTopic = selectedTopicIds.length === 0 || selectedTopicIds.includes(c.topicId);
          const matchesDiff = difficulty === 'all' || c.difficulty === difficulty;
          return matchesTopic && matchesDiff && Array.isArray(c.options) && c.options.length === 4;
        });

        if (filtered.length === 0) {
          onNotify(
            'No downloaded CSC 103 cards found offline for this selection. Download study decks while online first.',
            'error'
          );
          return;
        }

        // Fisher-Yates shuffle
        const pool = [...filtered];
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const chosen = pool.slice(0, Math.min(questionCount, pool.length));

        setActiveMode('individual');
        setIsOfflineExam(true);
        setIndividualSessionId(null);
        setExamTitle(`Offline CSC 103 Practice CBT (${chosen.length}Q)`);
        setOfflineGradingBank(
          chosen.map((c) => ({
            id: c.id,
            topicId: c.topicId,
            topicTitle: c.topicTitle,
            questionText: c.questionText,
            options: c.options,
            correctOptionIndex: c.correctOptionIndex,
            explanation: c.explanation,
            lectureRef: c.lectureRef,
          }))
        );
        setExamQuestions(
          chosen.map((c) => ({
            id: c.id,
            topicId: c.topicId,
            topicTitle: c.topicTitle,
            lectureRef: c.lectureRef,
            difficulty: c.difficulty,
            questionText: c.questionText,
            options: c.options,
          }))
        );
        setAnswers({});
        setCurrentIndex(0);
        setIndividualResult(null);
        setStartedAtMs(Date.now());
        setRemainingSeconds(timed ? durationMinutes * 60 : null);
        setConfirmSubmitOpen(false);
        setExamPhase('taking');
        onNotify('Running offline CBT from your downloaded study bank.', 'info');
      }
    } catch {
      onNotify('Network error starting CBT. Check your connection or study offline.', 'error');
    } finally {
      setStartingExam(false);
    }
  };

  const handleSubmitExam = useCallback(async () => {
    if (submittingExam) return;
    setSubmittingExam(true);
    const durationSeconds = Math.max(1, Math.round((Date.now() - startedAtMs) / 1000));

    try {
      if (activeMode === 'individual') {
        if (isOfflineExam || !isOnline || !individualSessionId) {
          const graded = gradeCbtSubmission(offlineGradingBank, answers);
          setIndividualResult(graded);
          setExamPhase('results');
          setConfirmSubmitOpen(false);
          await saveOfflineCbtResult({
            id: `cbt_offline_${Date.now()}`,
            title: examTitle,
            mode: 'individual',
            score: graded.score,
            totalQuestions: graded.totalQuestions,
            percentage: graded.percentage,
            correctCount: graded.correctCount,
            incorrectCount: graded.incorrectCount,
            unansweredCount: graded.unansweredCount,
            topicBreakdown: graded.topicBreakdown,
            completedAt: Date.now(),
            synced: false,
          });
          onNotify('Offline CBT graded and saved to this device.', 'success');
          return;
        }

        const res = await apiFetch(`/api/cbt/individual/${individualSessionId}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answers,
            durationSeconds,
            guestToken: guestToken ?? undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          onNotify(data.error || 'Could not grade CBT submission.', 'error');
          return;
        }
        const graded: CbtGradeResult = data.result;
        setIndividualResult(graded);
        setExamPhase('results');
        setConfirmSubmitOpen(false);
        safeStorageRemove('local', `${DRAFT_STORAGE_PREFIX}ind_${individualSessionId}`);
        await saveOfflineCbtResult({
          id: `cbt_${individualSessionId}`,
          title: examTitle,
          mode: 'individual',
          score: graded.score,
          totalQuestions: graded.totalQuestions,
          percentage: graded.percentage,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          topicBreakdown: graded.topicBreakdown,
          completedAt: Date.now(),
          synced: true,
        });
        onNotify(`CBT graded: ${graded.score}/${graded.totalQuestions} (${graded.percentage}%)`, 'success');
      } else if (activeMode === 'group' && activeGroupSession && activeSubmissionId) {
        const res = await apiFetch(`/api/cbt/group/${encodeURIComponent(activeGroupSession.code)}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            submissionId: activeSubmissionId,
            answers,
            durationSeconds,
            guestToken: guestToken ?? undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          onNotify(data.error || 'Could not submit Group CBT. Your answers are saved locally—try again.', 'error');
          return;
        }
        setGroupSummary(data.summary);
        setGroupLeaderboard(data.leaderboard ?? []);
        if (activeGroupSession.resultsReleased) {
          refreshActiveGroupDetails(activeGroupSession.code);
        }
        safeStorageRemove('local', `${DRAFT_STORAGE_PREFIX}group_${activeGroupSession.code}`);
        await saveOfflineCbtResult({
          id: `gcbt_${activeGroupSession.code}_${activeSubmissionId}`,
          title: activeGroupSession.title,
          mode: 'group',
          score: data.summary.score,
          totalQuestions: data.summary.totalQuestions,
          percentage: data.summary.percentage,
          correctCount: data.summary.correctCount,
          incorrectCount: data.summary.incorrectCount,
          unansweredCount: data.summary.unansweredCount,
          topicBreakdown: data.summary.topicBreakdown,
          completedAt: Date.now(),
          synced: true,
        });
        setExamPhase('results');
        setConfirmSubmitOpen(false);
        onNotify('Submitted! Your answers are locked and ranked on the Group CBT leaderboard.', 'success');
      }
    } catch {
      onNotify('Submission failed due to a network drop. Your answers are safely stored locally—retry when online.', 'error');
    } finally {
      setSubmittingExam(false);
    }
  }, [
    submittingExam,
    startedAtMs,
    activeMode,
    isOfflineExam,
    isOnline,
    individualSessionId,
    offlineGradingBank,
    answers,
    examTitle,
    guestToken,
    activeGroupSession,
    activeSubmissionId,
    refreshActiveGroupDetails,
    onNotify,
  ]);

  // Countdown timer effect
  useEffect(() => {
    if (examPhase !== 'taking' || remainingSeconds === null) return;
    if (remainingSeconds <= 0) {
      if (!autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        onNotify('Time is up! Submitting your CBT answers now.', 'info');
        handleSubmitExam();
      }
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [examPhase, remainingSeconds, handleSubmitExam, onNotify]);

  const handleCreateGroupCbt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authState.authenticated) {
      onNotify('Sign in with Google to host a Group CBT session.', 'error');
      return;
    }
    setCreatingGroup(true);
    try {
      const res = await apiFetch('/api/cbt/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: groupTitle.trim(),
          topicIds: groupTopicIds,
          questionCount: groupCount,
          durationMinutes: groupDuration,
          maxParticipants: groupMaxPlayers,
          accessPin: groupPin.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Could not create Group CBT session.', 'error');
        return;
      }
      setShowCreateGroup(false);
      setJoinCode(data.session.code);
      setJoinPin(groupPin.trim());
      onNotify(`Group CBT created! Share code ${data.session.code} with your classmates.`, 'success');
      fetchGroupSessions();
      // Auto-join the host into the session so they can take it or monitor & release results
      await joinGroupByCode(data.session.code, groupPin.trim());
    } catch {
      onNotify('Could not create Group CBT session.', 'error');
    } finally {
      setCreatingGroup(false);
    }
  };

  const joinGroupByCode = async (codeRaw: string, pinOverride?: string) => {
    const code = codeRaw.trim().toUpperCase();
    if (code.length < 4) {
      onNotify('Enter a valid Group CBT code.', 'error');
      return;
    }
    if (!authState.authenticated && (!guestName.trim() || !guestEmail.trim())) {
      onNotify('Enter your display name and email address to join as a guest.', 'error');
      return;
    }

    setJoiningGroup(true);
    autoSubmitTriggeredRef.current = false;
    try {
      const res = await apiFetch(`/api/cbt/group/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: authState.authenticated ? undefined : guestName.trim(),
          email: authState.authenticated ? undefined : guestEmail.trim().toLowerCase(),
          accessPin: (pinOverride ?? joinPin).trim() || undefined,
          guestToken: guestToken ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Could not join Group CBT session.', 'error');
        return;
      }

      if (!authState.authenticated && data.guestToken) {
        setGuestToken(data.guestToken);
        await saveGuestSession({
          displayName: guestName.trim(),
          email: guestEmail.trim().toLowerCase(),
          guestToken: data.guestToken,
        });
      }

      setActiveMode('group');
      setActiveGroupSession(data.session);
      setActiveSubmissionId(data.submissionId);
      setExamTitle(data.session.title);
      setExamQuestions(data.questions ?? []);
      setReleasedSolutions(null);

      // Restore any locally saved draft answers for this group CBT code
      let restoredAnswers: Record<string, number> = {};
      try {
        const raw = safeStorageGet('local', `${DRAFT_STORAGE_PREFIX}group_${code}`);
        if (raw) restoredAnswers = JSON.parse(raw);
      } catch {
        // ignore
      }
      setAnswers(restoredAnswers);
      setCurrentIndex(0);
      setStartedAtMs(Date.now());
      setRemainingSeconds(data.session.durationMinutes > 0 ? data.session.durationMinutes * 60 : null);
      setConfirmSubmitOpen(false);

      if (data.isSubmitted || data.session.status === 'closed') {
        setExamPhase('results');
        await refreshActiveGroupDetails(code);
      } else {
        setExamPhase('taking');
      }
    } catch {
      onNotify('Network error joining Group CBT.', 'error');
    } finally {
      setJoiningGroup(false);
    }
  };

  const handleReleaseGroupResults = async () => {
    if (!activeGroupSession) return;
    setReleasingResults(true);
    try {
      const res = await apiFetch(`/api/cbt/group/${encodeURIComponent(activeGroupSession.code)}/release`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Could not release results.', 'error');
        return;
      }
      setGroupLeaderboard(data.leaderboard ?? []);
      await refreshActiveGroupDetails(activeGroupSession.code);
      onNotify('Test closed and answers released to all participants.', 'success');
    } catch {
      onNotify('Failed to release Group CBT results.', 'error');
    } finally {
      setReleasingResults(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    const shareUrl = `${window.location.origin}/?cbt=${code}`;
    const copied = await safeCopyToClipboard(shareUrl);
    if (copied) {
      onNotify(`Invite link copied for Group CBT ${code}`, 'success');
    } else {
      onNotify(`Share code: ${code}`, 'info');
    }
  };

  const resetToSetup = () => {
    setExamPhase('setup');
    setConfirmSubmitOpen(false);
    setIndividualResult(null);
    setGroupSummary(null);
    setActiveGroupSession(null);
    setReleasedSolutions(null);
    setRemainingSeconds(null);
    setAnswers({});
  };

  const answeredCount = Object.keys(answers).length;
  const activeQuestion = examQuestions[currentIndex] ?? null;

  // =========================================================================
  // PHASE 2: ACTIVE CBT EXAM VIEW
  // =========================================================================
  if (examPhase === 'taking' && activeQuestion) {
    const selectedOption = answers[String(activeQuestion.id)];
    const isLowTime = remainingSeconds !== null && remainingSeconds <= 60;

    return (
      <div className="space-y-5 pb-8 max-w-4xl mx-auto">
        {/* Top Exam Header Bar */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>{activeMode === 'group' ? `Group CBT · ${activeGroupSession?.code}` : isOfflineExam ? 'Offline Practice CBT' : 'Individual CBT'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {answeredCount}/{examQuestions.length} answered
              </span>
            </div>
            <h1 className="font-display font-bold text-lg text-[#14141F] dark:text-white truncate mt-0.5">
              {examTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {activeMode === 'group' && activeGroupSession && (
              <>
                <button
                  type="button"
                  onClick={() => handleCopyInvite(activeGroupSession.code)}
                  className="min-h-[40px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-1.5 hover:bg-black/10 dark:hover:bg-white/12 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Code: {activeGroupSession.code}</span>
                </button>
                <a
                  href={buildWhatsAppShareUrl(
                    `Join my CSC 103 Group CBT "${activeGroupSession.title}"! Code: ${activeGroupSession.code} — ${getShareBaseUrl()}/?cbt=${activeGroupSession.code}`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Share Group CBT ${activeGroupSession.code} on WhatsApp`}
                  className="min-h-[40px] px-3 rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <WhatsAppIconSvg className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </>
            )}

            {remainingSeconds !== null && (
              <div
                className={`min-h-[40px] px-3.5 rounded-xl font-mono-num font-bold text-sm inline-flex items-center gap-1.5 ${
                  isLowTime
                    ? 'bg-red-500/15 text-red-500 border border-red-500/30'
                    : 'bg-[#7C5CFF]/12 text-[#7C5CFF]'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{formatCountdown(remainingSeconds)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="min-h-[40px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white font-semibold text-xs sm:text-sm cursor-pointer transition-colors"
            >
              Submit Test
            </button>
          </div>
        </div>

        {/* Inline Submit Confirmation Drawer */}
        {confirmSubmitOpen && (
          <div className="rounded-3xl bg-[#FACC15]/12 border border-[#FACC15]/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                Submit your CSC 103 CBT now?
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-0.5">
                You have answered <span className="font-mono-num font-semibold">{answeredCount}</span> of{' '}
                <span className="font-mono-num font-semibold">{examQuestions.length}</span> questions.
                {answeredCount < examQuestions.length
                  ? ` ${examQuestions.length - answeredCount} question(s) are still unanswered.`
                  : ' All questions answered!'}
                {activeMode === 'group' ? ' Submitted answers are locked immediately.' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#1E1E2C] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#14141F] dark:text-white cursor-pointer"
              >
                Keep Reviewing
              </button>
              <button
                type="button"
                onClick={handleSubmitExam}
                disabled={submittingExam}
                className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submittingExam ? 'Grading...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        )}

        {/* Question Card */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-mono-num font-semibold text-[#7C5CFF]">
              Question {currentIndex + 1} of {examQuestions.length}
            </span>
            <span>
              {activeQuestion.topicTitle} · {activeQuestion.lectureRef} · {activeQuestion.difficulty}
            </span>
          </div>

          <h2 className="font-display font-bold text-lg sm:text-xl leading-snug text-[#14141F] dark:text-white">
            {activeQuestion.questionText}
          </h2>

          <div className="space-y-3" role="radiogroup" aria-label="Answer options">
            {activeQuestion.options.map((opt, idx) => {
              const letter = ['A', 'B', 'C', 'D'][idx] ?? String(idx + 1);
              const isSelected = selectedOption === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    setAnswers((prev) => ({
                      ...prev,
                      [String(activeQuestion.id)]: idx,
                    }))
                  }
                  className={`w-full text-left min-h-[54px] px-4 py-3.5 rounded-2xl border transition-all flex items-start gap-3.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[#7C5CFF]/12 border-[#7C5CFF] text-[#14141F] dark:text-white'
                      : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/8 dark:border-white/8 text-zinc-700 dark:text-zinc-200 hover:border-[#7C5CFF]/50'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-xl text-xs font-mono-num font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-[#7C5CFF] text-white'
                        : 'bg-white dark:bg-[#1E1E2C] text-zinc-600 dark:text-zinc-300 border border-black/8 dark:border-white/10'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="text-sm sm:text-base leading-relaxed">{opt}</span>
                </button>
              );
            })}
          </div>

          {/* Previous / Next Navigation */}
          <div className="pt-3 flex items-center justify-between gap-3 border-t border-black/6 dark:border-white/6">
            <button
              type="button"
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="min-h-[44px] px-4 rounded-xl bg-black/5 dark:bg-white/8 text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            {currentIndex < examQuestions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.min(examQuestions.length - 1, i + 1))}
                className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <span>Next</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(true)}
                className="min-h-[44px] px-5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Finish & Submit</span>
              </button>
            )}
          </div>
        </div>

        {/* Question Number Grid Navigator */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Question Navigator
            </h3>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Jump to any question before submitting
            </span>
          </div>
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {examQuestions.map((q, idx) => {
              const isAnswered = answers[String(q.id)] !== undefined;
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className={`min-h-[40px] rounded-xl font-mono-num text-xs font-bold transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#7C5CFF] text-white ring-2 ring-[#7C5CFF]/40'
                      : isAnswered
                        ? 'bg-[#22C55E]/15 text-[#16A34A] dark:text-[#4ADE80] border border-[#22C55E]/30'
                        : 'bg-black/5 dark:bg-white/6 text-zinc-600 dark:text-zinc-300 hover:bg-black/10 dark:hover:bg-white/10'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PHASE 3: RESULTS VIEW (INDIVIDUAL OR GROUP)
  // =========================================================================
  if (examPhase === 'results') {
    const scoreObj = activeMode === 'individual' ? individualResult : groupSummary;

    return (
      <div className="space-y-6 pb-8 max-w-4xl mx-auto">
        {/* Top Result Summary Card */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#7C5CFF]">
                {activeMode === 'group'
                  ? `Group CBT · ${activeGroupSession?.code ?? ''}`
                  : isOfflineExam
                    ? 'Offline CBT Complete'
                    : 'Individual CBT Complete'}
              </p>
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#14141F] dark:text-white mt-1">
                {examTitle}
              </h1>
            </div>

            <button
              type="button"
              onClick={resetToSetup}
              className="min-h-[44px] px-4 rounded-xl bg-black/5 dark:bg-white/8 text-sm font-semibold text-[#14141F] dark:text-white hover:bg-black/10 dark:hover:bg-white/12 cursor-pointer"
            >
              Back to CBT Hub
            </button>
          </div>

          {scoreObj && (
            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-[#7C5CFF]/12 p-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Final Score</p>
                <p className="font-mono-num text-2xl font-extrabold text-[#7C5CFF] mt-1">
                  {scoreObj.score}/{scoreObj.totalQuestions}
                </p>
              </div>
              <div className="rounded-2xl bg-[#38BDF8]/12 p-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Percentage</p>
                <p className="font-mono-num text-2xl font-extrabold text-[#0284C7] dark:text-[#38BDF8] mt-1">
                  {scoreObj.percentage}%
                </p>
              </div>
              <div className="rounded-2xl bg-[#22C55E]/12 p-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Correct</p>
                <p className="font-mono-num text-2xl font-extrabold text-[#16A34A] dark:text-[#4ADE80] mt-1">
                  {scoreObj.correctCount}
                </p>
              </div>
              <div className="rounded-2xl bg-[#FF7A45]/12 p-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Missed / Skipped</p>
                <p className="font-mono-num text-2xl font-extrabold text-[#EA580C] dark:text-[#FF7A45] mt-1">
                  {scoreObj.incorrectCount + scoreObj.unansweredCount}
                </p>
              </div>
            </div>
          )}

          {/* Topic Breakdown Bars */}
          {scoreObj && scoreObj.topicBreakdown.length > 0 && (
            <div className="mt-6 pt-6 border-t border-black/6 dark:border-white/6 space-y-3">
              <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                Performance by Topic
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {scoreObj.topicBreakdown.map((tb) => (
                  <div
                    key={tb.topicId}
                    className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] p-3.5 border border-black/5 dark:border-white/6"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                      <span className="font-semibold text-[#14141F] dark:text-white truncate">{tb.topicTitle}</span>
                      <span className="font-mono-num text-zinc-600 dark:text-zinc-300 shrink-0">
                        {tb.correct}/{tb.total} ({tb.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#7C5CFF]"
                        style={{ width: `${Math.max(tb.percentage, 4)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Group CBT Live Leaderboard + Host Release Control */}
        {activeMode === 'group' && activeGroupSession && (
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-[#FACC15]" />
                  <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                    Group CBT Leaderboard
                  </h2>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Ranked by highest score, then fastest completion time.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => refreshActiveGroupDetails(activeGroupSession.code)}
                  className="min-h-[40px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>

                {activeGroupSession.isHost && !activeGroupSession.resultsReleased && (
                  <button
                    type="button"
                    onClick={handleReleaseGroupResults}
                    disabled={releasingResults}
                    className="min-h-[40px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{releasingResults ? 'Releasing...' : 'Close Test & Release Results'}</span>
                  </button>
                )}
              </div>
            </div>

            {groupLeaderboard.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400 py-4">
                Waiting for participants to submit their tests...
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-black/8 dark:border-white/8 text-xs text-zinc-500 dark:text-zinc-400">
                      <th className="py-2.5 pr-3">Rank</th>
                      <th className="py-2.5 pr-3">Student</th>
                      <th className="py-2.5 pr-3">Score</th>
                      <th className="py-2.5 pr-3">Time</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 dark:divide-white/6">
                    {groupLeaderboard.map((row) => (
                      <tr key={row.id}>
                        <td className="py-3 pr-3 font-mono-num font-bold text-[#7C5CFF]">#{row.rank}</td>
                        <td className="py-3 pr-3 font-semibold text-[#14141F] dark:text-white">{row.displayName}</td>
                        <td className="py-3 pr-3 font-mono-num">
                          {row.isSubmitted ? `${row.score}/${row.totalQuestions} (${row.percentage}%)` : '—'}
                        </td>
                        <td className="py-3 pr-3 font-mono-num text-xs text-zinc-500 dark:text-zinc-400">
                          {row.isSubmitted ? formatCountdown(row.durationSeconds) : 'In progress'}
                        </td>
                        <td className="py-3 text-xs">
                          <span
                            className={
                              row.isSubmitted
                                ? 'text-[#16A34A] dark:text-[#4ADE80] font-medium'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }
                          >
                            {row.isSubmitted ? 'Submitted' : 'Taking test'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!activeGroupSession.resultsReleased && (
              <div className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/6 dark:border-white/8 p-4 flex items-center gap-3 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                <Lock className="w-4 h-4 text-[#7C5CFF] shrink-0" />
                <span>
                  Correct answers and detailed explanations are hidden until the host closes the test and releases results.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Detailed Answer Review (Individual CBT) */}
        {activeMode === 'individual' && individualResult && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-xl text-[#14141F] dark:text-white">
              Answer Review & Explanations
            </h2>
            {individualResult.detailedReview.map((item, idx) => (
              <div
                key={item.questionId}
                className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Q{idx + 1} · {item.topicTitle} · {item.lectureRef}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                      item.isCorrect ? 'text-[#16A34A] dark:text-[#4ADE80]' : 'text-red-500'
                    }`}
                  >
                    {item.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5" />{' '}
                        {item.selectedOptionIndex === null ? 'Unanswered' : 'Incorrect'}
                      </>
                    )}
                  </span>
                </div>

                <h3 className="font-display font-semibold text-base text-[#14141F] dark:text-white">
                  {item.questionText}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                  {item.options.map((opt, optIdx) => {
                    const isCorrectOpt = optIdx === item.correctOptionIndex;
                    const isPickedWrong = optIdx === item.selectedOptionIndex && !isCorrectOpt;
                    return (
                      <div
                        key={optIdx}
                        className={`rounded-xl px-3.5 py-2.5 border ${
                          isCorrectOpt
                            ? 'bg-[#22C55E]/12 border-[#22C55E]/40 text-[#14141F] dark:text-white font-medium'
                            : isPickedWrong
                              ? 'bg-red-500/12 border-red-500/40 text-red-600 dark:text-red-300'
                              : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/5 dark:border-white/6 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        <span className="font-mono-num font-bold mr-2">{['A', 'B', 'C', 'D'][optIdx]}.</span>
                        {opt}
                      </div>
                    );
                  })}
                </div>

                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 bg-[#F6F6FB] dark:bg-[#101017] rounded-2xl p-3.5">
                  <span className="font-semibold text-[#7C5CFF]">Explanation: </span>
                  {item.explanation}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Released Solutions for Group CBT */}
        {activeMode === 'group' && releasedSolutions && releasedSolutions.length > 0 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-xl text-[#14141F] dark:text-white">
              Released Answers & Explanations
            </h2>
            {releasedSolutions.map((sol, idx) => (
              <div
                key={sol.id}
                className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-2.5"
              >
                <p className="font-display font-semibold text-base text-[#14141F] dark:text-white">
                  {idx + 1}. {sol.questionText}
                </p>
                <p className="text-sm font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                  Correct Answer: {['A', 'B', 'C', 'D'][sol.correctOptionIndex]}.{' '}
                  {sol.options[sol.correctOptionIndex] ?? ''}
                </p>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">{sol.explanation}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // PHASE 1: CBT HUB (INDIVIDUAL SETUP & GROUP CBT LOBBY)
  // =========================================================================
  return (
    <div className="space-y-6 pb-8">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#14141F] dark:text-white">
            CSC 103 Computer-Based Testing
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Practice solo online or offline, or compete with up to 50 classmates in a timed Group CBT.
          </p>
        </div>

        <div className="inline-flex rounded-2xl bg-black/5 dark:bg-white/6 p-1 self-start">
          <button
            type="button"
            onClick={() => setModeTab('individual')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              modeTab === 'individual'
                ? 'bg-white dark:bg-[#1E1E2C] text-[#14141F] dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Individual CBT
          </button>
          <button
            type="button"
            onClick={() => setModeTab('group')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              modeTab === 'group'
                ? 'bg-white dark:bg-[#1E1E2C] text-[#14141F] dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Group CBT
          </button>
        </div>
      </div>

      {modeTab === 'individual' ? (
        <div className="max-w-3xl mx-auto">
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-7 space-y-6">
            {!isOnline && (
              <div className="rounded-2xl bg-[#38BDF8]/12 border border-[#38BDF8]/30 p-3.5 flex items-center gap-3 text-xs sm:text-sm text-[#0369A1] dark:text-[#7DD3FC]">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  Offline mode active: Individual CBT will run locally using your downloaded CSC 103 question bank and save results on this device.
                </span>
              </div>
            )}

            {/* Question Count */}
            <div>
              <label className="block text-sm font-semibold text-[#14141F] dark:text-white mb-2.5">
                Number of Questions
              </label>
              <div className="grid grid-cols-4 gap-2.5">
                {([10, 20, 30, 50] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => {
                      setQuestionCount(cnt);
                      setDurationMinutes(Math.max(10, Math.round(cnt * 0.75)));
                    }}
                    className={`min-h-[48px] rounded-2xl border font-mono-num font-bold text-sm transition-colors cursor-pointer ${
                      questionCount === cnt
                        ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                        : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/8 dark:border-white/8 text-[#14141F] dark:text-white hover:border-[#7C5CFF]/50'
                    }`}
                  >
                    {cnt} Qs
                    {cnt === 20 && <span className="block text-[10px] font-sans font-normal opacity-80">Recommended</span>}
                  </button>
                ))}
              </div>
            </div>

            {/* Topics Selection with Select All & Crisp Tick Icons */}
            <div>
              {(() => {
                const allSelected =
                  topics.length > 0 && selectedTopicIds.length === topics.length;
                return (
                  <>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div>
                        <label className="text-sm font-semibold text-[#14141F] dark:text-white">
                          CSC 103 Topics
                        </label>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {selectedTopicIds.length === 0
                            ? 'Leave unselected or tap Select All to include every topic'
                            : `${selectedTopicIds.length} of ${topics.length} topic${selectedTopicIds.length === 1 ? '' : 's'} selected`}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="cbt-select-all-topics"
                        onClick={() =>
                          setSelectedTopicIds(allSelected ? [] : topics.map((t) => t.id))
                        }
                        className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
                          allSelected
                            ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#16A34A] dark:text-[#4ADE80]'
                            : 'bg-[#7C5CFF]/12 border-[#7C5CFF]/40 text-[#7C5CFF] hover:bg-[#7C5CFF]/20'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center ${
                            allSelected
                              ? 'bg-[#22C55E] text-white'
                              : 'border border-[#7C5CFF]/60'
                          }`}
                        >
                          {allSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <span>{allSelected ? 'All Selected' : 'Select All'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {topics.map((topic) => {
                        const active = selectedTopicIds.includes(topic.id);
                        return (
                          <button
                            key={topic.id}
                            type="button"
                            data-testid={`cbt-topic-${topic.id}`}
                            aria-pressed={active}
                            onClick={() => toggleTopicId(topic.id, false)}
                            className={`text-left min-h-[54px] px-3.5 py-2.5 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-3 transition-all cursor-pointer ${
                              active
                                ? 'bg-[#7C5CFF]/12 border-[#7C5CFF] text-[#14141F] dark:text-white font-semibold shadow-sm'
                                : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/6 dark:border-white/8 text-zinc-600 dark:text-zinc-300 hover:border-[#7C5CFF]/40'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <span className="block truncate">{topic.title}</span>
                              <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                                {topic.cardCount} questions
                              </span>
                            </div>
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                                active
                                  ? 'bg-[#22C55E] text-white scale-100 shadow-sm'
                                  : 'border border-black/15 dark:border-white/15 bg-transparent'
                              }`}
                              aria-hidden="true"
                            >
                              {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Difficulty & Timer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#14141F] dark:text-white mb-2">
                  Difficulty Mix
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['all', 'easy', 'medium', 'hard'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setDifficulty(lvl)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold capitalize border cursor-pointer ${
                        difficulty === lvl
                          ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                          : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/8 dark:border-white/8 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#14141F] dark:text-white mb-2">
                  Exam Timer
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimed(!timed)}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold border cursor-pointer ${
                      timed
                        ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-[#0284C7] dark:text-[#38BDF8]'
                        : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/8 dark:border-white/8 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {timed ? 'Timed' : 'Untimed'}
                  </button>
                  {timed && (
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Math.max(5, Math.min(120, Number(e.target.value) || 15)))}
                      aria-label="Exam duration in minutes"
                      className="w-24 min-h-[40px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm font-mono-num text-[#14141F] dark:text-white"
                    />
                  )}
                  {timed && <span className="text-xs text-zinc-500 dark:text-zinc-400">min</span>}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartIndividual}
              disabled={startingExam}
              className="w-full min-h-[52px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              <span>{startingExam ? 'Preparing Questions...' : `Start ${questionCount}-Question CBT`}</span>
            </button>
          </div>
        </div>
      ) : (
        /* GROUP CBT TAB */
        <div className="space-y-6">
          {!isOnline && (
            <div className="rounded-3xl bg-[#FF7A45]/12 border border-[#FF7A45]/30 p-5 flex items-center gap-3 text-sm text-[#C2410C] dark:text-[#FDBA74]">
              <WifiOff className="w-5 h-5 shrink-0" />
              <span>
                Group CBT requires an internet connection for live session codes, server-side grading, and shared leaderboards. Switch to Individual CBT to practice offline.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Join Group CBT Form */}
            <div className="lg:col-span-6 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                  Join a Group CBT
                </h2>
                <Users className="w-5 h-5 text-[#38BDF8]" />
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cbt-join-code" className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                      Session Code
                    </label>
                    <input
                      id="cbt-join-code"
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 8))}
                      placeholder="e.g. K7M9P2"
                      className="w-full min-h-[46px] rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm font-mono-num uppercase text-[#14141F] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cbt-join-pin" className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                      Access PIN (if required)
                    </label>
                    <input
                      id="cbt-join-pin"
                      type="password"
                      value={joinPin}
                      onChange={(e) => setJoinPin(e.target.value.slice(0, 12))}
                      placeholder="Optional"
                      className="w-full min-h-[46px] rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
                    />
                  </div>
                </div>

                {!authState.authenticated && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label htmlFor="cbt-guest-name" className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                        Display Name
                      </label>
                      <input
                        id="cbt-guest-name"
                        type="text"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="Your name on leaderboard"
                        className="w-full min-h-[46px] rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="cbt-guest-email" className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                        Email Address
                      </label>
                      <input
                        id="cbt-guest-email"
                        type="email"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full min-h-[46px] rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => joinGroupByCode(joinCode)}
                  disabled={!isOnline || joiningGroup}
                  className="w-full min-h-[48px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>{joiningGroup ? 'Joining Session...' : 'Join Group CBT'}</span>
                </button>
              </div>
            </div>

            {/* Host a Group CBT Panel */}
            <div className="lg:col-span-6 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                    Host a Group CBT
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Up to 50 participants · Same test, ranked by score & speed
                  </p>
                </div>
                {authState.authenticated && (
                  <button
                    type="button"
                    onClick={() => setShowCreateGroup((v) => !v)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{showCreateGroup ? 'Close' : 'New Test'}</span>
                  </button>
                )}
              </div>

              {!authState.authenticated ? (
                <div className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] p-4 space-y-3">
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                    Sign in with Google to create and host Group CBT exams, control result release, and save history across devices.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={!isOnline}
                    className="min-h-[44px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Sign in with Google to Host
                  </button>
                </div>
              ) : showCreateGroup ? (
                <form onSubmit={handleCreateGroupCbt} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={groupTitle}
                    onChange={(e) => setGroupTitle(e.target.value)}
                    placeholder="Test title (e.g. CSC 103 Friday Quiz)"
                    className="w-full min-h-[44px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3.5 text-sm text-[#14141F] dark:text-white"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Questions</label>
                      <select
                        value={groupCount}
                        onChange={(e) => setGroupCount(Number(e.target.value) as 10 | 20 | 30 | 50)}
                        className="w-full min-h-[40px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-2.5 text-xs text-[#14141F] dark:text-white"
                      >
                        <option value={10}>10 Qs</option>
                        <option value={20}>20 Qs</option>
                        <option value={30}>30 Qs</option>
                        <option value={50}>50 Qs</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Minutes</label>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        value={groupDuration}
                        onChange={(e) => setGroupDuration(Math.max(5, Math.min(120, Number(e.target.value) || 20)))}
                        className="w-full min-h-[40px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-2.5 text-xs font-mono-num text-[#14141F] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Max Players</label>
                      <input
                        type="number"
                        min={2}
                        max={50}
                        value={groupMaxPlayers}
                        onChange={(e) => setGroupMaxPlayers(Math.max(2, Math.min(50, Number(e.target.value) || 50)))}
                        className="w-full min-h-[40px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-2.5 text-xs font-mono-num text-[#14141F] dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Topics
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGroupTopicIds(
                            groupTopicIds.length === topics.length ? [] : topics.map((t) => t.id)
                          )
                        }
                        className="text-[11px] font-semibold text-[#7C5CFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>
                          {groupTopicIds.length === topics.length ? 'Clear All' : 'Select All'}
                        </span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {topics.map((t) => {
                        const active = groupTopicIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => toggleTopicId(t.id, true)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                                : 'bg-[#F6F6FB] dark:bg-[#101017] border-black/8 dark:border-white/8 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {active && (
                              <span className="w-3.5 h-3.5 rounded-full bg-[#22C55E] text-white inline-flex items-center justify-center">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                            <span>{t.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={groupPin}
                    onChange={(e) => setGroupPin(e.target.value.slice(0, 12))}
                    placeholder="Optional access PIN"
                    className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3.5 text-xs text-[#14141F] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={creatingGroup}
                    className="w-full min-h-[46px] rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                  >
                    {creatingGroup ? 'Creating Group CBT...' : 'Create & Launch Session'}
                  </button>
                </form>
              ) : (
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                  Click <strong className="text-[#14141F] dark:text-white">New Test</strong> to generate a shared CSC 103 mock exam with a join code and live leaderboard.
                </p>
              )}
            </div>
          </div>

          {/* Open Group CBT Sessions List */}
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                Active Group CBT Sessions
              </h2>
              <button
                type="button"
                onClick={fetchGroupSessions}
                disabled={!isOnline || loadingGroups}
                className="min-h-[36px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingGroups ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {groupSessions.length === 0 ? (
              <div className="py-6 flex flex-col items-center text-center">
                <EmptyStateSvg variant="cbt" className="w-24 h-20 mb-2" />
                <p className="text-sm font-semibold text-[#14141F] dark:text-white">No open Group CBT tests right now</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Host one for your study group or enter a session code above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {groupSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/6 dark:border-white/8 p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-display font-bold text-sm text-[#14141F] dark:text-white truncate">
                        {sess.title}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Host: {sess.hostDisplayName} · {sess.questionCount} Qs · {sess.durationMinutes} min
                        {sess.hasPin ? ' · PIN' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={buildWhatsAppShareUrl(
                          `Join my CSC 103 Group CBT "${sess.title}"! Code: ${sess.code} — ${getShareBaseUrl()}/?cbt=${sess.code}`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Share Group CBT ${sess.code} on WhatsApp`}
                        className="min-h-[38px] min-w-[38px] rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-white flex items-center justify-center transition-colors"
                      >
                        <WhatsAppIconSvg className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(sess.code)}
                        aria-label={`Copy invite link for ${sess.code}`}
                        className="min-h-[38px] min-w-[38px] rounded-xl bg-white dark:bg-[#1E1E2C] border border-black/8 dark:border-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setJoinCode(sess.code);
                          if (authState.authenticated && !sess.hasPin) {
                            joinGroupByCode(sess.code);
                          }
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold cursor-pointer"
                      >
                        {sess.code}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <GenerationLoaderOverlay
        open={startingExam || creatingGroup}
        variant="cbt"
        title={creatingGroup ? 'Creating Group CBT Exam' : 'Preparing CBT Questions'}
      />
    </div>
  );
};

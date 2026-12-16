import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Info,
  Lock,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  Sparkles,
  StopCircle,
  UserMinus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  getGuestSession,
  saveGuestSession,
  saveOfflineAwards,
  saveOfflineGameResult,
} from '../lib/offlineDb';
import {
  clearSavedActiveMatch,
  markTabInActiveGame,
  saveActiveMatch,
} from '../lib/activeMatchStorage';
import type {
  ActiveMatchResumeInfo,
  AuthState,
  AwardRecord,
  CourseTopic,
  GameParticipantView,
  ProjectedGameState,
  PublicRoomSummary,
} from '../types';
import { EmptyStateSvg, MedalIllustrationSvg, WhatsAppIconSvg } from './Illustrations';
import { GenerationLoaderOverlay } from './GenerationLoaderOverlay';
import { FlashcardExplanationModal } from './AppPopups';
import { abbreviateSourceTitle, truncateText } from '../lib/flashcardFormat';
import { buildWhatsAppShareUrl, getShareBaseUrl } from '../lib/whatsappShare';
import { safeCopyToClipboard } from '../lib/browserCompat';

const TrophyCelebration3D = React.lazy(() =>
  import('./TrophyCelebration3D').then((m) => ({ default: m.TrophyCelebration3D }))
);

function formatCountdown(deadlineMs: number, nowMs: number): string {
  const remainingSec = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface PlayViewProps {
  theme: 'dark' | 'light';
  isOnline: boolean;
  authState: AuthState;
  topics: CourseTopic[];
  publicRooms: PublicRoomSummary[];
  initialRoomCode?: string | null;
  resumeMatch?: ActiveMatchResumeInfo | null;
  onClearResumeMatch?: () => void;
  onActiveMatchChange?: () => void;
  onRefreshRooms: () => void;
  onSignIn: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export const PlayView: React.FC<PlayViewProps> = ({
  theme,
  isOnline,
  authState,
  topics,
  publicRooms,
  initialRoomCode,
  resumeMatch,
  onClearResumeMatch,
  onActiveMatchChange,
  onRefreshRooms,
  onSignIn,
  onNotify,
}) => {
  // Lobby creation & join form state
  const [subMode, setSubMode] = useState<'join' | 'host'>('join');
  const [joinCode, setJoinCode] = useState(initialRoomCode ?? '');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Host room creation fields
  const [roomName, setRoomName] = useState('CSC 103 Study Circle');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);
  const [questionMode, setQuestionMode] = useState<'generate_as_we_go' | 'fixed'>('generate_as_we_go');
  const [targetQuestionCount, setTargetQuestionCount] = useState<10 | 20 | 30 | 50>(20);
  const [maxParticipants, setMaxParticipants] = useState(12);
  const [accessPin, setAccessPin] = useState('');

  // Active room session state
  const [activeRoom, setActiveRoom] = useState<PublicRoomSummary | null>(null);
  const [gameState, setGameState] = useState<ProjectedGameState | null>(null);
  const [participantKey, setParticipantKey] = useState<string | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [rankings, setRankings] = useState<GameParticipantView[]>([]);
  const [roomAwards, setRoomAwards] = useState<AwardRecord[]>([]);
  const [answerFlipped, setAnswerFlipped] = useState(false);
  const [explanationModalOpen, setExplanationModalOpen] = useState(false);
  const [submittingVerdict, setSubmittingVerdict] = useState(false);
  const [startingGame, setStartingGame] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const wsRef = useRef<WebSocket | null>(null);
  const lastQuestionIdRef = useRef<number | null>(null);
  const lastPresenceEventIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode.toUpperCase());
      setSubMode('join');
    }
  }, [initialRoomCode]);

  // Load stored guest identity for fast rejoining
  useEffect(() => {
    getGuestSession().then((saved) => {
      if (saved) {
        setGuestName(saved.displayName);
        setGuestEmail(saved.email);
        setGuestToken(saved.guestToken);
      }
    });
  }, []);

  // Reset answer card flip whenever the active question changes
  useEffect(() => {
    const qId = gameState?.currentQuestion?.id ?? null;
    if (qId !== lastQuestionIdRef.current) {
      lastQuestionIdRef.current = qId;
      setAnswerFlipped(false);
      setExplanationModalOpen(false);
    }
  }, [gameState?.currentQuestion?.id]);

  const fetchRoomSnapshot = useCallback(
    async (code: string, pKey: string | null, gToken: string | null) => {
      const headers: Record<string, string> = {};
      if (pKey) headers['x-participant-key'] = pKey;
      if (gToken) headers['x-guest-token'] = gToken;
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(code)}`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      setActiveRoom(data.room);
      setGameState(data.game);
      setIsHost(Boolean(data.isHost));
      if (data.rankings) setRankings(data.rankings);
      if (data.awards) setRoomAwards(data.awards);
    },
    []
  );

  // Real-time WebSocket subscription with auto-reconnect
  useEffect(() => {
    if (!activeRoom?.code || !participantKey) return;
    let closedByUser = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (typeof WebSocket === 'undefined') {
        setWsConnected(false);
        return;
      }
      let ws: WebSocket;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      } catch {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        try {
          ws.send(
            JSON.stringify({
              type: 'subscribe',
              channelType: 'room',
              code: activeRoom.code,
              participantKey,
            })
          );
        } catch {
          // ignore transient socket state errors
        }
        // Sync full state immediately upon connect / reconnect
        void fetchRoomSnapshot(activeRoom.code, participantKey, guestToken);
      };

      ws.onerror = () => {
        setWsConnected(false);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.type === 'room:state' && msg.room && msg.game) {
            setActiveRoom(msg.room);
            setGameState(msg.game);
            if (msg.game.status === 'finished') {
              void fetchRoomSnapshot(msg.room.code, participantKey, guestToken);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [activeRoom?.code, participantKey, guestToken, fetchRoomSnapshot]);

  // Live 1-second ticker when a host-disconnect 10-minute countdown is active
  useEffect(() => {
    if (!gameState?.hostDisconnectDeadlineMs || gameState.status === 'finished') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [gameState?.hostDisconnectDeadlineMs, gameState?.status]);

  // Auto-resume an active un-exited match (from Home Resume Card or browser refresh)
  useEffect(() => {
    if (!resumeMatch || !isOnline) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      setJoinError(null);
      try {
        const headers: Record<string, string> = {
          'x-participant-key': resumeMatch.participantKey,
        };
        if (resumeMatch.guestToken) headers['x-guest-token'] = resumeMatch.guestToken;
        const res = await apiFetch(`/api/rooms/${encodeURIComponent(resumeMatch.code)}`, { headers });
        if (!res.ok) {
          clearSavedActiveMatch();
          onActiveMatchChange?.();
          onNotify('That previous game is no longer active.', 'info');
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (!data.room || data.room.status === 'finished' || data.game?.isViewerRemoved) {
          clearSavedActiveMatch();
          onActiveMatchChange?.();
          onNotify(
            data.game?.isViewerRemoved
              ? 'You were removed from that game by the host.'
              : 'That previous game has already finished.',
            'info'
          );
          return;
        }

        if (resumeMatch.guestToken) {
          setGuestToken(resumeMatch.guestToken);
        }
        lastPresenceEventIdRef.current = data.game?.lastPresenceEvent?.id ?? null;
        setActiveRoom(data.room);
        setGameState(data.game);
        setParticipantKey(resumeMatch.participantKey);
        setIsHost(Boolean(data.isHost || resumeMatch.isHost));
        setSavedLocally(false);
        markTabInActiveGame(data.room.code);
        saveActiveMatch({
          code: data.room.code,
          name: data.room.name,
          participantKey: resumeMatch.participantKey,
          guestToken: resumeMatch.guestToken,
          isHost: Boolean(data.isHost || resumeMatch.isHost),
          hostDisplayName: data.room.hostDisplayName,
          savedAt: Date.now(),
        });
        onNotify(
          data.isHost || resumeMatch.isHost
            ? `Rejoined "${data.room.name}" as Host!`
            : `Rejoined "${data.room.name}"!`,
          'success'
        );
      } catch {
        onNotify('Could not reconnect to your previous game.', 'error');
      } finally {
        if (!cancelled) {
          setBusy(false);
          onClearResumeMatch?.();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resumeMatch, isOnline, onClearResumeMatch, onActiveMatchChange, onNotify]);

  // Handle real-time presence events (player left/rejoined, host paused/resumed, removed, host timeout)
  useEffect(() => {
    if (!gameState || !participantKey) return;

    // If current viewer was removed by the host, exit cleanly and clear saved active match
    if (gameState.isViewerRemoved) {
      clearSavedActiveMatch();
      wsRef.current?.close();
      setActiveRoom(null);
      setGameState(null);
      setParticipantKey(null);
      setRankings([]);
      setRoomAwards([]);
      onActiveMatchChange?.();
      onRefreshRooms();
      onNotify('You were removed from the game by the host.', 'error');
      return;
    }

    const ev = gameState.lastPresenceEvent;
    if (!ev || ev.id === lastPresenceEventIdRef.current) return;
    lastPresenceEventIdRef.current = ev.id;

    if (ev.kind === 'left' && ev.participantKey !== participantKey) {
      onNotify(`${ev.displayName} left the game (connection lost). They can still rejoin.`, 'info');
    } else if (ev.kind === 'rejoined' && ev.participantKey !== participantKey) {
      onNotify(`${ev.displayName} rejoined the game!`, 'success');
    } else if (ev.kind === 'host_left' && ev.participantKey !== participantKey) {
      onNotify(`Host ${ev.displayName} disconnected — game paused (10-min countdown started).`, 'error');
    } else if (ev.kind === 'host_rejoined' && ev.participantKey !== participantKey) {
      onNotify(`Host ${ev.displayName} is back — game resumed!`, 'success');
    } else if (ev.kind === 'removed' && ev.participantKey !== participantKey) {
      onNotify(`${ev.displayName} was removed from the game.`, 'info');
    } else if (ev.kind === 'explicit_leave' && ev.participantKey !== participantKey) {
      onNotify(`${ev.displayName} exited the game.`, 'info');
    } else if (ev.kind === 'host_timeout') {
      onNotify('Host did not rejoin within 10 minutes. Game ended.', 'error');
    }
  }, [gameState, participantKey, onActiveMatchChange, onRefreshRooms, onNotify]);

  // Save finished game result & awards locally into IndexedDB and clear active-match resume marker
  useEffect(() => {
    if (!activeRoom || gameState?.status !== 'finished' || !participantKey) return;
    clearSavedActiveMatch();
    onActiveMatchChange?.();

    if (savedLocally) return;
    const sorted = rankings.length > 0 ? rankings : [...gameState.participants].sort((a, b) => b.score - a.score);
    const myIdx = sorted.findIndex((p) => p.key === participantKey);
    const me = myIdx >= 0 ? sorted[myIdx] : null;
    if (!me) return;

    const myAwards = roomAwards.filter((a) => a.participantKey === participantKey);
    void saveOfflineGameResult({
      id: `${activeRoom.code}_${Date.now()}`,
      roomCode: activeRoom.code,
      roomName: activeRoom.name,
      rank: myIdx + 1,
      score: me.score,
      correctAnswers: me.correctAnswers,
      wrongAttempts: me.wrongAttempts,
      totalPlayers: sorted.length,
      awardsEarned: myAwards.map((a) => a.title),
      completedAt: Date.now(),
    });
    if (myAwards.length > 0) {
      void saveOfflineAwards(myAwards.map((a) => ({ ...a, sourceId: activeRoom.code })));
    }
    setSavedLocally(true);
  }, [activeRoom, gameState, participantKey, rankings, roomAwards, savedLocally, onActiveMatchChange]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('An internet connection is required to host a live multiplayer game.', 'error');
      return;
    }
    if (!authState.authenticated) {
      onNotify('Please sign in with Google to host a multiplayer game.', 'error');
      return;
    }
    setBusy(true);
    setJoinError(null);
    try {
      const res = await apiFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: roomName.trim(),
          visibility,
          topicIds: selectedTopicIds,
          questionMode,
          targetQuestionCount: questionMode === 'fixed' ? targetQuestionCount : null,
          maxParticipants,
          accessPin: accessPin.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create game.');

      setActiveRoom(data.room);
      setGameState(data.game);
      setParticipantKey(data.participantKey);
      setIsHost(true);
      setSavedLocally(false);
      lastPresenceEventIdRef.current = data.game?.lastPresenceEvent?.id ?? null;
      saveActiveMatch({
        code: data.room.code,
        name: data.room.name,
        participantKey: data.participantKey,
        guestToken: null,
        isHost: true,
        hostDisplayName: data.room.hostDisplayName,
        savedAt: Date.now(),
      });
      markTabInActiveGame(data.room.code);
      onActiveMatchChange?.();
      onRefreshRooms();
      onNotify(`Game ${data.room.code} created! Share the code with your classmates.`, 'success');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Failed to create game.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (e?: React.FormEvent, overrideCode?: string) => {
    e?.preventDefault();
    if (!isOnline) {
      onNotify('An internet connection is required to join a live multiplayer game.', 'error');
      return;
    }
    const targetCode = (overrideCode ?? joinCode).trim().toUpperCase();
    if (targetCode.length < 4) {
      setJoinError('Enter a valid 6-character game code.');
      return;
    }
    if (!authState.authenticated && (!guestName.trim() || !guestEmail.trim())) {
      setJoinError('Please enter your display name and email address to join as a guest.');
      return;
    }

    setBusy(true);
    setJoinError(null);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(targetCode)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          displayName: authState.authenticated ? undefined : guestName.trim(),
          email: authState.authenticated ? undefined : guestEmail.trim(),
          accessPin: joinPin.trim() || undefined,
          guestToken: guestToken ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not join game.');

      if (data.guestToken && !authState.authenticated) {
        setGuestToken(data.guestToken);
        await saveGuestSession({
          displayName: guestName.trim(),
          email: guestEmail.trim().toLowerCase(),
          guestToken: data.guestToken,
        });
      }

      const effectiveToken = data.guestToken ?? guestToken ?? null;
      const viewerIsHost = Boolean(authState.user && data.room.hostUserId === authState.user.id);
      setActiveRoom(data.room);
      setGameState(data.game);
      setParticipantKey(data.participantKey);
      setIsHost(viewerIsHost);
      setSavedLocally(false);
      lastPresenceEventIdRef.current = data.game?.lastPresenceEvent?.id ?? null;
      saveActiveMatch({
        code: data.room.code,
        name: data.room.name,
        participantKey: data.participantKey,
        guestToken: viewerIsHost ? null : effectiveToken,
        isHost: viewerIsHost,
        hostDisplayName: data.room.hostDisplayName,
        savedAt: Date.now(),
      });
      markTabInActiveGame(data.room.code);
      onActiveMatchChange?.();
      onNotify(`Joined ${data.room.name}!`, 'success');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Failed to join game.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartGame = async () => {
    if (!activeRoom) return;
    setBusy(true);
    setStartingGame(true);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(activeRoom.code)}/start`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start game.');
      setActiveRoom(data.room);
      setGameState(data.game);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not start game.', 'error');
    } finally {
      setBusy(false);
      setStartingGame(false);
    }
  };

  const handleJudge = async (verdict: 'correct' | 'wrong') => {
    if (!activeRoom || !gameState || submittingVerdict) return;
    setSubmittingVerdict(true);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(activeRoom.code)}/judge`, {
        method: 'POST',
        body: JSON.stringify({
          verdict,
          turnVersion: gameState.turnVersion,
          participantKey,
          guestToken: guestToken ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record judgment.');
      setActiveRoom(data.room);
      setGameState(data.game);
      setAnswerFlipped(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not judge answer.', 'error');
    } finally {
      setSubmittingVerdict(false);
    }
  };

  const handleHostControl = async (
    action: 'pause' | 'resume' | 'end' | 'remove',
    targetParticipantKey?: string
  ) => {
    if (!activeRoom) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(activeRoom.code)}/control`, {
        method: 'POST',
        body: JSON.stringify({ action, targetParticipantKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Host action failed.');
      setActiveRoom(data.room);
      setGameState(data.game);
      if (action === 'end') {
        await fetchRoomSnapshot(activeRoom.code, participantKey, guestToken);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Host action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const buildRoomInviteText = () => {
    if (!activeRoom) return '';
    const url = `${getShareBaseUrl()}/?room=${activeRoom.code}`;
    return `Join my CSC 103 Study flashcard game "${activeRoom.name}"! Game Code: ${activeRoom.code} — ${url}`;
  };

  const shareInvite = async () => {
    if (!activeRoom) return;
    const url = `${getShareBaseUrl()}/?room=${activeRoom.code}`;
    const text = buildRoomInviteText();
    if (navigator.share) {
      try {
        await navigator.share({ title: `CSC 103 Study — ${activeRoom.name}`, text, url });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    const copied = await safeCopyToClipboard(text);
    onNotify(
      copied ? 'Invite link and game code copied to clipboard!' : `Share game code: ${activeRoom.code}`,
      copied ? 'success' : 'info'
    );
  };

  const shareResultSummary = async () => {
    if (!activeRoom || !gameState) return;
    const sorted = rankings.length > 0 ? rankings : [...gameState.participants].sort((a, b) => b.score - a.score);
    const me = sorted.find((p) => p.key === participantKey);
    const rank = sorted.findIndex((p) => p.key === participantKey) + 1;
    const text = `I finished #${rank || 1} with ${me?.score ?? 0} pts in "${activeRoom.name}" on CSC 103 Study!`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CSC 103 Study Match Result', text });
        return;
      } catch {}
    }
    const copied = await safeCopyToClipboard(text);
    onNotify(
      copied ? 'Match summary copied to clipboard!' : text,
      copied ? 'success' : 'info'
    );
  };

  const leaveRoom = async () => {
    const leavingCode = activeRoom?.code ?? null;
    const wasFinished = gameState?.status === 'finished';

    // Explicit exit clears browser resume state and tells the server so this is NOT treated as a network drop
    clearSavedActiveMatch();
    wsRef.current?.close();
    wsRef.current = null;

    if (leavingCode && !wasFinished && isOnline) {
      try {
        const headers: Record<string, string> = {};
        if (guestToken) headers['x-guest-token'] = guestToken;
        await apiFetch(`/api/rooms/${encodeURIComponent(leavingCode)}/leave`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ guestToken: guestToken ?? undefined }),
        });
      } catch {
        // ignore if already finished
      }
    }

    setActiveRoom(null);
    setGameState(null);
    setParticipantKey(null);
    setRankings([]);
    setRoomAwards([]);
    setSavedLocally(false);
    lastPresenceEventIdRef.current = null;
    onActiveMatchChange?.();
    onRefreshRooms();
  };

  // =========================================================================
  // RENDER 1: ACTIVE GAME / LOBBY / RESULTS VIEW
  // =========================================================================
  if (activeRoom && gameState) {
    const questioner = gameState.participants.find((p) => p.key === gameState.currentQuestionerKey);
    const responder = gameState.participants.find((p) => p.key === gameState.currentResponderKey);
    const me = gameState.participants.find((p) => p.key === participantKey);
    const sortedScoreboard = [...gameState.participants].sort((a, b) => b.score - a.score);

    // FINISHED RESULTS & PODIUM SCREEN
    if (gameState.status === 'finished') {
      const finalRanks = rankings.length > 0 ? rankings : sortedScoreboard;
      const myRankIdx = finalRanks.findIndex((p) => p.key === participantKey);
      const myStats = myRankIdx >= 0 ? finalRanks[myRankIdx] : null;
      const myAwards = roomAwards.filter((a) => a.participantKey === participantKey);
      const durationSec =
        gameState.startedAtMs && gameState.finishedAtMs
          ? Math.max(1, Math.round((gameState.finishedAtMs - gameState.startedAtMs) / 1000))
          : 0;
      const durationLabel = `${Math.floor(durationSec / 60)}m ${durationSec % 60}s`;

      const viewerRank = myRankIdx >= 0 ? myRankIdx + 1 : 1;
      const cupHeadline =
        viewerRank === 1
          ? 'Congratulations, Champion!'
          : viewerRank === 2
            ? '2nd Place — Silver Trophy!'
            : viewerRank === 3
              ? '3rd Place — Bronze Trophy!'
              : `Great Effort — Finished #${viewerRank}!`;
      const cupSubtitle =
        viewerRank === 1
          ? 'You won the Gold Cup!'
          : viewerRank === 2
            ? 'You earned the Silver Cup!'
            : viewerRank === 3
              ? 'You earned the Bronze Cup!'
              : finalRanks[0]
                ? `Winner: ${finalRanks[0].displayName} (${finalRanks[0].score} pts)`
                : 'Thanks for playing!';

      return (
        <div className="space-y-6 pb-8">
          {gameState.endedReason === 'host_timeout' && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-500/35 px-4 py-3 text-xs sm:text-sm font-medium text-amber-800 dark:text-amber-200 flex items-center gap-2.5">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                This game ended automatically because the host did not rejoin within the 10-minute window.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#7C5CFF]">Match Complete · {activeRoom.code}</p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14141F] dark:text-white">
                {activeRoom.name} Results
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {gameState.totalQuestionsCompleted} questions played · Duration {durationLabel} · Saved locally
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={buildWhatsAppShareUrl(
                  `I finished #${viewerRank} with ${myStats?.score ?? 0} pts in "${activeRoom.name}" on CSC 103 Study! ${getShareBaseUrl()}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-2xl bg-[#25D366] hover:bg-[#1FB858] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <WhatsAppIconSvg className="w-4 h-4" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={shareResultSummary}
                className="min-h-[44px] px-4 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share Summary</span>
              </button>
              <button
                type="button"
                onClick={() => void leaveRoom()}
                className="min-h-[44px] px-4 rounded-2xl bg-black/6 dark:bg-white/10 text-sm font-semibold text-[#14141F] dark:text-white cursor-pointer"
              >
                Back to Lobby
              </button>
            </div>
          </div>

          {/* Frameless 3D Winning Cup Celebration — No Card Wrapper, No Controls, Drag-to-Orbit Only */}
          <div className="flex flex-col items-center text-center pt-2">
            <p className="font-display text-xl sm:text-2xl font-extrabold text-[#14141F] dark:text-white">
              {cupHeadline}
            </p>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              {cupSubtitle}
            </p>
            <div className="w-full max-w-lg mx-auto">
              <Suspense
                fallback={
                  <div className="h-[300px] sm:h-[360px] flex items-center justify-center">
                    <MedalIllustrationSvg
                      tier={viewerRank === 1 ? 'gold' : viewerRank === 2 ? 'silver' : viewerRank === 3 ? 'bronze' : 'special'}
                      className="w-32 h-32 animate-celebrate"
                    />
                  </div>
                }
              >
                <TrophyCelebration3D rank={viewerRank} theme={theme} />
              </Suspense>
            </div>
          </div>

          {/* Top 3 Podium & Personal Stats */}
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 flex flex-col justify-between">
            <div>
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white mb-4">
                Top 3 Podium
              </h2>
              <div className="grid grid-cols-3 gap-3 items-end pt-4 max-w-xl mx-auto">
                {[1, 0, 2].map((pos) => {
                  const p = finalRanks[pos];
                  if (!p) return <div key={pos} />;
                  const height = pos === 0 ? 'h-36 bg-[#7C5CFF]' : pos === 1 ? 'h-28 bg-[#38BDF8]' : 'h-24 bg-[#FF7A45]';
                  return (
                    <div key={p.key} className="flex flex-col items-center text-center">
                      <MedalIllustrationSvg
                        tier={pos === 0 ? 'gold' : pos === 1 ? 'silver' : 'bronze'}
                        className="w-11 h-11 mb-1 animate-celebrate"
                      />
                      <p className="text-xs sm:text-sm font-bold text-[#14141F] dark:text-white truncate max-w-full">
                        {p.displayName}
                      </p>
                      <p className="font-mono-num text-xs text-zinc-500 dark:text-zinc-400 mb-2">
                        {p.score} pts
                      </p>
                      <div className={`w-full rounded-t-2xl ${height} flex items-center justify-center text-white font-display font-extrabold text-xl`}>
                        #{pos + 1}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {myStats && (
              <div className="mt-6 pt-5 border-t border-black/8 dark:border-white/10">
                <p className="text-xs font-medium text-[#7C5CFF]">Your Match Performance</p>
                <div className="grid grid-cols-4 gap-2 mt-2">
                  <div>
                    <p className="font-mono-num text-xl font-bold text-[#14141F] dark:text-white">#{myRankIdx + 1}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Rank</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-xl font-bold text-[#7C5CFF]">{myStats.score}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Points</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-xl font-bold text-emerald-500">{myStats.correctAnswers}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Correct</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-xl font-bold text-[#FF7A45]">{myStats.wrongAttempts}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Misses</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {myAwards.length > 0 && (
            <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6">
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white mb-4">
                Your Earned Awards
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {myAwards.map((aw, i) => (
                  <div
                    key={`${aw.awardCode}-${i}`}
                    className="flex items-center gap-3.5 rounded-2xl bg-[#F6F6FA] dark:bg-[#101017] p-4"
                  >
                    <MedalIllustrationSvg tier={aw.tier} className="w-12 h-12 shrink-0" />
                    <div>
                      <p className="font-display font-bold text-sm text-[#14141F] dark:text-white">{aw.title}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{aw.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6">
            <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white mb-4">
              Full Participant Rankings
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-black/8 dark:border-white/10 text-xs text-zinc-500 dark:text-zinc-400">
                    <th className="py-2.5 pr-3">Rank</th>
                    <th className="py-2.5 pr-3">Participant</th>
                    <th className="py-2.5 pr-3">Score</th>
                    <th className="py-2.5 pr-3">Correct</th>
                    <th className="py-2.5 pr-3">Misses</th>
                    <th className="py-2.5">Questioner Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 dark:divide-white/6">
                  {finalRanks.map((p, idx) => (
                    <tr key={p.key} className={p.key === participantKey ? 'bg-[#7C5CFF]/8 font-semibold' : ''}>
                      <td className="py-3 pr-3 font-mono-num">#{idx + 1}</td>
                      <td className="py-3 pr-3 text-[#14141F] dark:text-white">
                        {p.displayName} {p.key === participantKey ? '(You)' : ''}
                      </td>
                      <td className="py-3 pr-3 font-mono-num font-bold text-[#7C5CFF]">{p.score}</td>
                      <td className="py-3 pr-3 font-mono-num">{p.correctAnswers}</td>
                      <td className="py-3 pr-3 font-mono-num">{p.wrongAttempts}</td>
                      <td className="py-3 font-mono-num">{p.questionerPoints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      );
    }

    // WAITING LOBBY SCREEN
    if (gameState.status === 'lobby') {
      const selectedTopicNames =
        activeRoom.topicIds.length === 0
          ? 'All CSC 103 Topics'
          : topics
              .filter((t) => activeRoom.topicIds.includes(t.id))
              .map((t) => t.title)
              .join(', ');

      return (
        <div className="space-y-6 pb-8">
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#7C5CFF]">
                  Waiting Lobby · {activeRoom.visibility === 'private' ? 'Private Game' : 'Public Game'} · Hosted by{' '}
                  {activeRoom.hostDisplayName}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14141F] dark:text-white mt-1">
                  {activeRoom.name}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                  {selectedTopicNames} ·{' '}
                  {activeRoom.questionMode === 'fixed'
                    ? `Fixed ${activeRoom.targetQuestionCount} questions`
                    : 'Generate As We Go (batches of 10)'}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] px-4 py-2.5 text-center border border-black/8 dark:border-white/10">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Game Code</p>
                  <p className="font-mono-num text-xl font-bold tracking-widest text-[#7C5CFF]" data-testid="room-code-display">
                    {activeRoom.code}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={leaveRoom}
                  aria-label="Leave game"
                  className="min-h-[44px] min-w-[44px] rounded-2xl bg-black/6 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-red-500 cursor-pointer"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void shareInvite()}
                className="min-h-[44px] px-4 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share Invite Link</span>
              </button>
              <a
                href={buildWhatsAppShareUrl(buildRoomInviteText())}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="lobby-whatsapp-invite"
                className="min-h-[44px] px-4 rounded-2xl bg-[#25D366] hover:bg-[#1FB858] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <WhatsAppIconSvg className="w-4 h-4" />
                <span>WhatsApp Invite</span>
              </a>
              <button
                type="button"
                onClick={async () => {
                  const copied = await safeCopyToClipboard(activeRoom.code);
                  onNotify(
                    copied ? `Copied game code ${activeRoom.code}` : `Game code: ${activeRoom.code}`,
                    copied ? 'success' : 'info'
                  );
                }}
                className="min-h-[44px] px-4 rounded-2xl bg-black/6 dark:bg-white/10 text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>Copy Code</span>
              </button>
            </div>
          </div>

          <GenerationLoaderOverlay
            open={startingGame}
            variant="game"
            title="Preparing Flashcard Game"
          />

          {gameState.hostDisconnectDeadlineMs && (
            <div
              data-testid="host-countdown-banner"
              className="rounded-2xl bg-amber-500/15 border border-amber-500/40 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Clock className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <p className="font-display font-bold text-sm text-amber-800 dark:text-amber-200">
                    Host {activeRoom.hostDisplayName} temporarily disconnected
                  </p>
                  <p className="text-xs text-amber-700/90 dark:text-amber-300/80">
                    Waiting for host to rejoin. Lobby closes automatically if host does not return.
                  </p>
                </div>
              </div>
              <span
                data-testid="host-countdown-timer"
                className="font-mono-num text-base font-extrabold text-amber-700 dark:text-amber-200 px-3 py-1 rounded-xl bg-amber-500/20 shrink-0"
              >
                {formatCountdown(gameState.hostDisconnectDeadlineMs, nowMs)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                  Seated Participants ({gameState.participants.length} / {activeRoom.maxParticipants})
                </h2>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {wsConnected ? 'Live sync active' : 'Reconnecting...'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {gameState.participants.map((p, idx) => (
                  <div
                    key={p.key}
                    className={`flex items-center justify-between gap-3 rounded-2xl bg-[#F6F6FA] dark:bg-[#101017] px-4 py-3.5 transition-opacity ${
                      !p.isConnected ? 'opacity-70 border border-amber-500/30' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] font-mono-num text-xs font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#14141F] dark:text-white truncate">
                          {p.displayName} {p.key === participantKey ? '(You)' : ''}
                        </p>
                        <p className="text-xs flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              p.isConnected ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          <span
                            className={
                              p.isConnected
                                ? 'text-zinc-500 dark:text-zinc-400'
                                : 'text-amber-600 dark:text-amber-400 font-medium'
                            }
                          >
                            {!p.isConnected
                              ? 'Disconnected · Can rejoin'
                              : p.userId === activeRoom.hostUserId
                                ? 'Host · Online'
                                : 'Online · Ready'}
                          </span>
                        </p>
                      </div>
                    </div>

                    {isHost && p.key !== participantKey && (
                      <button
                        type="button"
                        onClick={() => handleHostControl('remove', p.key)}
                        aria-label={`Remove ${p.displayName}`}
                        className="p-2 rounded-xl text-zinc-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <UserMinus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 flex flex-col justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                  Ready to Play?
                </h2>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
                  Seat order matches the list on the left. Once at least 2 players join, the host starts the match and Seat #1 asks Seat #2 aloud.
                </p>
              </div>

              {isHost ? (
                <button
                  type="button"
                  disabled={busy || gameState.participants.length < 2}
                  onClick={handleStartGame}
                  className="w-full min-h-[52px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] disabled:opacity-50 text-white font-display font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-5 h-5" />
                  <span>
                    {gameState.participants.length < 2
                      ? 'Waiting for 2+ Players'
                      : busy
                        ? 'Preparing Questions...'
                        : 'Start Flashcard Game'}
                  </span>
                </button>
              ) : (
                <div className="rounded-2xl bg-[#7C5CFF]/10 p-4 text-sm text-[#7C5CFF] font-medium">
                  Waiting for {activeRoom.hostDisplayName} to start the match...
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    // ACTIVE / PAUSED ROLE-BASED GAME SCREEN
    return (
      <div className="space-y-5 pb-8">
        {/* Compact Game Header */}
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {activeRoom.name} · Code {activeRoom.code} ·{' '}
              {gameState.questionMode === 'fixed'
                ? `Question ${gameState.currentQuestionNumber} of ${gameState.targetQuestionCount}`
                : `Question #${gameState.currentQuestionNumber} · ${gameState.remainingPreparedCount} prepared`}
            </p>
            <div className="flex items-center gap-2 mt-1">
              <span className="font-display font-bold text-base text-[#14141F] dark:text-white">
                {gameState.status === 'paused'
                  ? gameState.pausedByHostDisconnect
                    ? 'Game Paused · Waiting for Host'
                    : 'Game Paused by Host'
                  : gameState.isViewerQuestioner
                    ? `Your Turn to Ask ${responder?.displayName ?? ''}`
                    : gameState.isViewerResponder
                      ? `You Are Being Asked by ${questioner?.displayName ?? ''}`
                      : `${questioner?.displayName ?? ''} is asking ${responder?.displayName ?? ''}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {me && (
              <div className="rounded-2xl bg-[#7C5CFF]/12 px-3.5 py-2 text-right">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Your Score</p>
                <p className="font-mono-num text-base font-bold text-[#7C5CFF]">{me.score} pts</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => void leaveRoom()}
              aria-label="Leave active game"
              className="min-h-[44px] min-w-[44px] rounded-2xl bg-black/6 dark:bg-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-red-500 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Host Disconnected Auto-Pause 10-Minute Countdown Banner */}
        {gameState.pausedByHostDisconnect && gameState.hostDisconnectDeadlineMs && (
          <div
            data-testid="host-countdown-banner"
            className="rounded-2xl bg-amber-500/15 border border-amber-500/40 px-5 py-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Clock className="w-5 h-5 text-amber-500 shrink-0" />
              <div>
                <p className="font-display font-bold text-sm sm:text-base text-amber-800 dark:text-amber-200">
                  Host {activeRoom.hostDisplayName} left the game — Match Paused
                </p>
                <p className="text-xs text-amber-700/90 dark:text-amber-300/80">
                  Play resumes automatically when the host rejoins. Everyone will be logged out if the countdown hits 00:00.
                </p>
              </div>
            </div>
            <div
              data-testid="host-countdown-timer"
              className="font-mono-num text-lg font-extrabold text-amber-700 dark:text-amber-200 px-3.5 py-1.5 rounded-xl bg-amber-500/20 shrink-0"
            >
              {formatCountdown(gameState.hostDisconnectDeadlineMs, nowMs)}
            </div>
          </div>
        )}

        {/* Role Banner for Active Responder */}
        {gameState.isViewerResponder && gameState.status === 'active' && (
          <div className="rounded-2xl bg-[#FF7A45] text-white px-5 py-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-display font-bold text-base">It is your turn to answer aloud!</p>
              <p className="text-xs text-white/90">
                Speak your answer clearly to {questioner?.displayName}. You have one attempt on this question.
              </p>
            </div>
            <Sparkles className="w-6 h-6 shrink-0" />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Question Card Stage */}
          <div className="lg:col-span-8 space-y-4">
            {gameState.currentQuestion && (
              <div className="card-perspective">
                <div className={`card-flip-inner ${answerFlipped && gameState.isViewerQuestioner ? 'is-flipped' : ''}`}>
                  {/* FRONT: Question shown to ALL participants */}
                  <div
                    aria-hidden={answerFlipped && gameState.isViewerQuestioner}
                    className={`card-face rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 p-5 sm:p-8 min-h-[290px] flex flex-col justify-between overflow-hidden ${
                      answerFlipped && gameState.isViewerQuestioner ? 'pointer-events-none' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-4 min-w-0">
                        <span
                          className="truncate min-w-0"
                          title={`${gameState.currentQuestion.topicTitle} · ${gameState.currentQuestion.lectureRef} · ${gameState.currentQuestion.difficulty}`}
                        >
                          {truncateText(gameState.currentQuestion.topicTitle, 22)} ·{' '}
                          {abbreviateSourceTitle('', gameState.currentQuestion.lectureRef, 10)} ·{' '}
                          <span className="capitalize">{gameState.currentQuestion.difficulty}</span>
                        </span>
                        <span className="font-mono-num shrink-0 font-semibold">
                          Q#{gameState.currentQuestionNumber}
                        </span>
                      </div>

                      <h2
                        className={`font-display font-bold leading-snug text-[#14141F] dark:text-white break-words ${
                          gameState.currentQuestion.questionText.length > 170
                            ? 'text-base sm:text-lg'
                            : gameState.currentQuestion.questionText.length > 105
                              ? 'text-lg sm:text-xl'
                              : 'text-xl sm:text-2xl'
                        }`}
                      >
                        {gameState.currentQuestion.questionText}
                      </h2>
                    </div>

                    <div className="mt-6 pt-4 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
                        <span>Questioner: </span>
                        <strong className="text-[#14141F] dark:text-white">{questioner?.displayName}</strong>
                        <span className="mx-2">·</span>
                        <span>Answering: </span>
                        <strong className="text-[#FF7A45]">{responder?.displayName}</strong>
                      </div>

                      {gameState.isViewerQuestioner ? (
                        <button
                          type="button"
                          onClick={() => setAnswerFlipped(true)}
                          className="min-h-[44px] px-4 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
                        >
                          <Eye className="w-4 h-4" />
                          <span>Reveal Private Answer</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Answer visible only to {questioner?.displayName}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* BACK: PRIVATE ANSWER — Rendered ONLY for Active Questioner (Explanation opens in popup) */}
                  {gameState.isViewerQuestioner && (
                    <div
                      aria-hidden={!answerFlipped}
                      className={`card-face card-face-back absolute inset-0 rounded-3xl bg-[#1D1838] text-white border border-[#7C5CFF]/40 p-5 sm:p-8 flex flex-col justify-between overflow-hidden ${
                        !answerFlipped ? 'pointer-events-none' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[#C7B8FF] min-w-0">
                        <span className="truncate min-w-0">Private Answer · Keep tilted away</span>
                        <button
                          type="button"
                          onClick={() => setAnswerFlipped(false)}
                          className="inline-flex items-center gap-1 text-white/85 hover:text-white shrink-0 px-2 py-1 rounded-lg bg-white/10 cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Hide</span>
                        </button>
                      </div>

                      <div className="my-3 overflow-hidden">
                        <p
                          className={`font-display font-bold text-[#FACC15] leading-snug break-words ${
                            (gameState.currentQuestion.privateAnswerText?.length ?? 0) > 160
                              ? 'text-sm sm:text-base'
                              : (gameState.currentQuestion.privateAnswerText?.length ?? 0) > 90
                                ? 'text-base sm:text-lg'
                                : 'text-xl sm:text-2xl'
                          }`}
                        >
                          {gameState.currentQuestion.privateAnswerText}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <p className="text-[11px] sm:text-xs text-zinc-300 truncate min-w-0">
                          Judge {responder?.displayName}’s answer below.
                        </p>
                        {gameState.currentQuestion.privateExplanation && (
                          <button
                            type="button"
                            data-testid="play-see-more-explanation-btn"
                            onClick={() => setExplanationModalOpen(true)}
                            className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                          >
                            <Info className="w-3.5 h-3.5 text-[#38BDF8]" />
                            <span>See More Explanation</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {gameState.currentQuestion && gameState.isViewerQuestioner && (
              <FlashcardExplanationModal
                open={explanationModalOpen}
                answerText={gameState.currentQuestion.privateAnswerText ?? ''}
                explanation={gameState.currentQuestion.privateExplanation ?? ''}
                sourceLabel={`${gameState.currentQuestion.topicTitle} · ${gameState.currentQuestion.lectureRef}`}
                onClose={() => setExplanationModalOpen(false)}
              />
            )}

            {/* ACTIVE QUESTIONER VERDICT CONTROLS (Large Thumb-Zone Buttons) */}
            {gameState.isViewerQuestioner && gameState.status === 'active' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={submittingVerdict}
                  onClick={() => handleJudge('wrong')}
                  className="min-h-[58px] rounded-2xl bg-[#FF7A45] hover:bg-[#E86632] disabled:opacity-50 text-white font-display font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                  <span>Wrong · Pass</span>
                </button>
                <button
                  type="button"
                  disabled={submittingVerdict}
                  onClick={() => handleJudge('correct')}
                  className="min-h-[58px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-display font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Check className="w-5 h-5" />
                  <span>Correct · +1 Pt</span>
                </button>
              </div>
            )}

            {/* Previous Round Explanation Summary */}
            {gameState.lastRoundSummary && (
              <div className="rounded-2xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4 text-sm">
                <p className="text-xs font-medium text-[#7C5CFF]">
                  Last Question (#{gameState.lastRoundSummary.questionNumber}) ·{' '}
                  {gameState.lastRoundSummary.outcome === 'answered_correctly'
                    ? `${gameState.lastRoundSummary.winnerName} answered correctly (+1 pt)`
                    : `Nobody answered — Questioner ${gameState.lastRoundSummary.winnerName} earned +1 pt`}
                </p>
                <p className="mt-1 font-semibold text-[#14141F] dark:text-white">
                  Answer: {gameState.lastRoundSummary.answerText}
                </p>
                {gameState.lastRoundSummary.explanation && (
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {gameState.lastRoundSummary.explanation}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Live Scoreboard & Host Controls */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
              <h3 className="font-display font-bold text-base text-[#14141F] dark:text-white mb-3">
                Live Scoreboard & Turn Order
              </h3>
              <ul className="space-y-2.5">
                {gameState.participants.map((p) => {
                  const isQ = p.key === gameState.currentQuestionerKey;
                  const isR = p.key === gameState.currentResponderKey;
                  const tried = gameState.attemptedKeysForCurrentQuestion.includes(p.key);

                  return (
                    <li
                      key={p.key}
                      className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-sm transition-opacity ${
                        !p.isConnected
                          ? 'bg-amber-500/10 border border-amber-500/35 opacity-80'
                          : isR
                            ? 'bg-[#FF7A45]/15 border border-[#FF7A45]/40'
                            : isQ
                              ? 'bg-[#7C5CFF]/15 border border-[#7C5CFF]/40'
                              : 'bg-[#F6F6FA] dark:bg-[#101017]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#14141F] dark:text-white truncate flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              p.isConnected ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          <span className="truncate">
                            {p.displayName} {p.key === participantKey ? '(You)' : ''}
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 pl-3.5">
                          {!p.isConnected ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              Left game · Reconnecting
                            </span>
                          ) : isQ ? (
                            'Asking'
                          ) : isR ? (
                            'Answering now'
                          ) : tried ? (
                            'Attempted'
                          ) : (
                            'Waiting'
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num font-bold text-[#7C5CFF]">{p.score}</span>
                        {isHost && p.key !== participantKey && (
                          <button
                            type="button"
                            onClick={() => handleHostControl('remove', p.key)}
                            aria-label={`Remove ${p.displayName} from game`}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {isHost && (
              <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-[#FACC15]" />
                  <h3 className="font-display font-bold text-sm text-[#14141F] dark:text-white">
                    Host Controls
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleHostControl(gameState.status === 'paused' ? 'resume' : 'pause')}
                    className="min-h-[44px] rounded-xl bg-black/6 dark:bg-white/10 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {gameState.status === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    <span>{gameState.status === 'paused' ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleHostControl('end')}
                    className="min-h-[44px] rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <StopCircle className="w-4 h-4" />
                    <span>End Match</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER 2: PLAY LOBBY (JOIN BY CODE, PUBLIC ROOMS, HOST A ROOM)
  // =========================================================================
  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14141F] dark:text-white">
            Multiplayer Flashcard Game
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Sit together, ask aloud, and let the server track turns, private answers, and scores.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-2xl bg-black/6 dark:bg-white/8">
          <button
            type="button"
            onClick={() => setSubMode('join')}
            className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
              subMode === 'join'
                ? 'bg-[#7C5CFF] text-white'
                : 'text-zinc-600 dark:text-zinc-300 hover:text-[#14141F] dark:hover:text-white'
            }`}
          >
            Join a Game
          </button>
          <button
            type="button"
            onClick={() => setSubMode('host')}
            className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
              subMode === 'host'
                ? 'bg-[#7C5CFF] text-white'
                : 'text-zinc-600 dark:text-zinc-300 hover:text-[#14141F] dark:hover:text-white'
            }`}
          >
            Host a Game
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-500/30 p-4 flex items-center gap-3 text-sm text-amber-800 dark:text-amber-200">
          <WifiOff className="w-5 h-5 shrink-0" />
          <p>
            You are offline. Hosting or joining live multiplayer games requires an internet connection—switch to <strong>Study Decks</strong> or <strong>Individual CBT</strong> to continue studying offline.
          </p>
        </div>
      )}

      {joinError && (
        <div
          role="alert"
          className="rounded-2xl bg-red-500/12 border border-red-500/30 p-4 flex items-center gap-3 text-sm text-red-700 dark:text-red-300"
        >
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>{joinError}</span>
        </div>
      )}

      {subMode === 'join' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Join by Code Form */}
          <form
            onSubmit={handleJoinRoom}
            className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4"
          >
            <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
              Join by Game Code
            </h2>

            <div>
              <label htmlFor="join-code-input" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Game Code
              </label>
              <input
                id="join-code-input"
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 8))}
                placeholder="e.g. K7M9PX"
                className="w-full min-h-[48px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 font-mono-num text-base tracking-widest uppercase text-[#14141F] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            {!authState.authenticated && (
              <>
                <div>
                  <label htmlFor="guest-name-input" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Your Display Name (Guest)
                  </label>
                  <input
                    id="guest-name-input"
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="e.g. Chinedu A."
                    className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                  />
                </div>
                <div>
                  <label htmlFor="guest-email-input" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="guest-email-input"
                    type="email"
                    required
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="you@student.edu"
                    className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="join-pin-input" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Access PIN (Optional — only if host set one)
              </label>
              <input
                id="join-pin-input"
                type="password"
                value={joinPin}
                onChange={(e) => setJoinPin(e.target.value)}
                placeholder="Leave blank if open"
                className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !isOnline}
              className="w-full min-h-[50px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] disabled:opacity-50 text-white font-display font-bold text-sm cursor-pointer"
            >
              {busy ? 'Joining Game...' : 'Join Game'}
            </button>
          </form>

          {/* Discoverable Public Games */}
          <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                  Open Public Games
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tap any game below to fill its code and join
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshRooms}
                aria-label="Refresh public games"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-black/6 dark:bg-white/8 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {publicRooms.length === 0 ? (
              <div className="py-10 flex flex-col items-center text-center">
                <EmptyStateSvg variant="rooms" className="w-28 h-24" />
                <p className="font-display font-bold text-base text-[#14141F] dark:text-white mt-3">
                  No public games running right now
                </p>
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1 max-w-xs">
                  Start the first CSC 103 table and share the code with friends beside you.
                </p>
                <button
                  type="button"
                  onClick={() => setSubMode('host')}
                  className="mt-4 min-h-[44px] px-5 rounded-2xl bg-[#7C5CFF] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Host a Game</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {publicRooms.map((r) => (
                  <div
                    key={r.code}
                    className="rounded-2xl bg-[#F6F6FA] dark:bg-[#101017] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-display font-bold text-base text-[#14141F] dark:text-white">
                        {r.name}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Host: {r.hostDisplayName} · Code <span className="font-mono-num">{r.code}</span> ·{' '}
                        {r.participantCount ?? 1}/{r.maxParticipants} players ·{' '}
                        {r.questionMode === 'fixed' ? `${r.targetQuestionCount}Q Fixed` : 'Generate As We Go'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setJoinCode(r.code);
                        if (authState.authenticated || (guestName.trim() && guestEmail.trim())) {
                          void handleJoinRoom(undefined, r.code);
                        } else {
                          onNotify('Enter your guest name and email on the left, then tap Join Game.', 'info');
                        }
                      }}
                      className="min-h-[42px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* HOST GAME CREATION FORM */
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 sm:p-8 max-w-3xl">
          {!authState.authenticated ? (
            <div className="py-8 text-center space-y-4">
              <Users className="w-10 h-10 text-[#7C5CFF] mx-auto" />
              <h2 className="font-display font-bold text-xl text-[#14141F] dark:text-white">
                Sign in with Google to Host a Game
              </h2>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                Registered students can host games, control game pacing, and save match history across devices. Your friends can still join as guests without signing in.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[48px] px-6 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white font-semibold text-sm cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : (
            <form onSubmit={handleCreateRoom} className="space-y-6">
              <div>
                <h2 className="font-display font-bold text-xl text-[#14141F] dark:text-white">
                  Configure New Multiplayer Game
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Server-authoritative turns · Private answer reveal · Automatic batch-of-10 generation
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="host-room-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Game Name
                  </label>
                  <input
                    id="host-room-name"
                    type="text"
                    required
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Game Visibility
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['public', 'private'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVisibility(v)}
                        className={`min-h-[46px] rounded-2xl text-sm font-semibold capitalize border transition-colors cursor-pointer ${
                          visibility === v
                            ? 'bg-[#7C5CFF] text-white border-[#7C5CFF]'
                            : 'bg-[#F3F3FA] dark:bg-[#101017] text-zinc-600 dark:text-zinc-300 border-black/10 dark:border-white/10'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Question Selection Mode */}
              <div>
                <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                  Question Selection Mode
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setQuestionMode('generate_as_we_go')}
                    className={`text-left rounded-2xl p-4 border transition-colors cursor-pointer ${
                      questionMode === 'generate_as_we_go'
                        ? 'border-[#7C5CFF] bg-[#7C5CFF]/10'
                        : 'border-black/10 dark:border-white/10 bg-[#F6F6FA] dark:bg-[#101017]'
                    }`}
                  >
                    <p className="font-display font-bold text-sm text-[#14141F] dark:text-white">
                      Mode B: Generate As We Go
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Continuous batches of 10 from approved bank + AI. Never stops early; host ends anytime.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setQuestionMode('fixed')}
                    className={`text-left rounded-2xl p-4 border transition-colors cursor-pointer ${
                      questionMode === 'fixed'
                        ? 'border-[#7C5CFF] bg-[#7C5CFF]/10'
                        : 'border-black/10 dark:border-white/10 bg-[#F6F6FA] dark:bg-[#101017]'
                    }`}
                  >
                    <p className="font-display font-bold text-sm text-[#14141F] dark:text-white">
                      Mode A: Fixed Question Set
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Pick 10, 20, 30, or 50 unique questions. Game finishes automatically when done.
                    </p>
                  </button>
                </div>

                {questionMode === 'fixed' && (
                  <div className="mt-3 flex items-center gap-2">
                    {([10, 20, 30, 50] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setTargetQuestionCount(cnt)}
                        className={`min-h-[42px] px-4 rounded-xl text-sm font-mono-num font-bold cursor-pointer ${
                          targetQuestionCount === cnt
                            ? 'bg-[#7C5CFF] text-white'
                            : 'bg-black/6 dark:bg-white/10 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {cnt}Q
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Topic Selector */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    CSC 103 Topics ({selectedTopicIds.length === 0 ? 'All Topics Selected' : `${selectedTopicIds.length} selected`})
                  </span>
                  {selectedTopicIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTopicIds([])}
                      className="text-xs text-[#7C5CFF] hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {topics.map((t) => {
                    const active = selectedTopicIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setSelectedTopicIds((prev) =>
                            prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                          )
                        }
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#7C5CFF] text-white border-[#7C5CFF]'
                            : 'bg-[#F3F3FA] dark:bg-[#101017] text-zinc-700 dark:text-zinc-300 border-black/10 dark:border-white/10'
                        }`}
                      >
                        {t.title}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="host-max-players" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Max Participants ({maxParticipants})
                  </label>
                  <input
                    id="host-max-players"
                    type="range"
                    min={2}
                    max={30}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                    className="w-full accent-[#7C5CFF]"
                  />
                </div>
                <div>
                  <label htmlFor="host-pin" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Optional Access PIN
                  </label>
                  <input
                    id="host-pin"
                    type="text"
                    value={accessPin}
                    onChange={(e) => setAccessPin(e.target.value.slice(0, 10))}
                    placeholder="Leave blank for open code"
                    className="w-full min-h-[44px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !isOnline}
                className="w-full min-h-[52px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] disabled:opacity-50 text-white font-display font-bold text-base cursor-pointer"
              >
                {busy ? 'Creating Game...' : 'Create Multiplayer Game'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

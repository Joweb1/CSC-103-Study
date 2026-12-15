export type QuestionMode = 'fixed' | 'generate_as_we_go';
export type GameStatus = 'lobby' | 'active' | 'paused' | 'finished';

export interface GameQuestionItem {
  id: number;
  topicId: number;
  topicTitle: string;
  subtopic: string;
  lectureRef: string;
  difficulty: string;
  questionText: string;
  answerText: string;
  explanation: string;
}

export interface GameParticipantState {
  key: string;
  userId: number | null;
  guestIdentityId: number | null;
  displayName: string;
  seatOrder: number;
  score: number;
  correctAnswers: number;
  wrongAttempts: number;
  questionerPoints: number;
  earlyMisses: number;
  topicCorrect: Record<string, number>;
  isReady: boolean;
  isConnected: boolean;
  isRemoved: boolean;
}

export interface LastRoundSummary {
  questionNumber: number;
  questionText: string;
  answerText: string;
  explanation: string;
  outcome: 'answered_correctly' | 'questioner_won' | 'skipped';
  winnerKey: string | null;
  winnerName: string | null;
  timestamp: number;
}

export const HOST_DISCONNECT_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

export type PresenceEventKind =
  | 'left'
  | 'rejoined'
  | 'host_left'
  | 'host_rejoined'
  | 'removed'
  | 'explicit_leave'
  | 'host_timeout';

export interface PresenceEvent {
  id: string;
  kind: PresenceEventKind;
  participantKey: string;
  displayName: string;
  timestamp: number;
}

export type GameEndReason = 'completed' | 'host_ended' | 'host_timeout' | 'insufficient_players';

export interface AuthoritativeGameState {
  status: GameStatus;
  questionMode: QuestionMode;
  targetQuestionCount: number | null;
  participants: GameParticipantState[];
  questionQueue: GameQuestionItem[];
  usedQuestionIds: number[];
  currentQuestionIndex: number;
  currentQuestionNumber: number;
  currentQuestionerKey: string | null;
  currentResponderKey: string | null;
  attemptedKeysForCurrentQuestion: string[];
  turnVersion: number;
  lastRoundSummary: LastRoundSummary | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  totalQuestionsCompleted: number;
  batchGenerationInFlight: boolean;
  hostKey?: string | null;
  pausedByHostDisconnect?: boolean;
  hostDisconnectedAtMs?: number | null;
  hostDisconnectDeadlineMs?: number | null;
  endedReason?: GameEndReason | null;
  lastPresenceEvent?: PresenceEvent | null;
}

export interface PublicQuestionView {
  id: number;
  topicId: number;
  topicTitle: string;
  subtopic: string;
  lectureRef: string;
  difficulty: string;
  questionText: string;
  /** ONLY populated for the active questioner — strictly undefined for everyone else */
  privateAnswerText?: string;
  privateExplanation?: string;
}

export interface ProjectedGameView {
  status: GameStatus;
  questionMode: QuestionMode;
  targetQuestionCount: number | null;
  participants: GameParticipantState[];
  currentQuestionNumber: number;
  preparedQuestionsCount: number;
  remainingPreparedCount: number;
  currentQuestionerKey: string | null;
  currentResponderKey: string | null;
  attemptedKeysForCurrentQuestion: string[];
  turnVersion: number;
  currentQuestion: PublicQuestionView | null;
  lastRoundSummary: LastRoundSummary | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  totalQuestionsCompleted: number;
  isViewerQuestioner: boolean;
  isViewerResponder: boolean;
  isViewerRemoved: boolean;
  hostKey: string | null;
  pausedByHostDisconnect: boolean;
  hostDisconnectedAtMs: number | null;
  hostDisconnectDeadlineMs: number | null;
  endedReason: GameEndReason | null;
  lastPresenceEvent: PresenceEvent | null;
}

export interface ComputedAward {
  participantKey: string;
  awardCode: string;
  title: string;
  description: string;
  tier: 'gold' | 'silver' | 'bronze' | 'special';
}

export function getActiveParticipants(participants: GameParticipantState[]): GameParticipantState[] {
  return [...participants]
    .filter((p) => !p.isRemoved)
    .sort((a, b) => a.seatOrder - b.seatOrder);
}

export function findNextEligibleResponder(
  participants: GameParticipantState[],
  questionerKey: string,
  afterKey: string,
  attemptedKeys: string[]
): string | null {
  const active = getActiveParticipants(participants);
  if (active.length < 2) return null;

  const startIdx = active.findIndex((p) => p.key === afterKey);
  const baseIdx = startIdx >= 0 ? startIdx : active.findIndex((p) => p.key === questionerKey);
  if (baseIdx < 0) return null;

  const attemptedSet = new Set(attemptedKeys);
  for (let offset = 1; offset < active.length; offset++) {
    const candidate = active[(baseIdx + offset) % active.length];
    if (candidate.key !== questionerKey && !attemptedSet.has(candidate.key)) {
      return candidate.key;
    }
  }
  return null;
}

export function createInitialGameState(params: {
  participants: GameParticipantState[];
  questionQueue: GameQuestionItem[];
  questionMode: QuestionMode;
  targetQuestionCount: number | null;
  hostKey?: string | null;
  nowMs?: number;
}): AuthoritativeGameState {
  const active = getActiveParticipants(params.participants);
  if (active.length < 2) {
    throw new Error('At least 2 participants are required to start a multiplayer flashcard game.');
  }
  if (params.questionQueue.length === 0) {
    throw new Error('No questions are available for the selected topics.');
  }

  const startingQuestioner = active[0];
  const startingResponder = findNextEligibleResponder(active, startingQuestioner.key, startingQuestioner.key, []);

  return {
    status: 'active',
    questionMode: params.questionMode,
    targetQuestionCount: params.questionMode === 'fixed' ? params.targetQuestionCount : null,
    participants: active.map((p) => ({
      ...p,
      score: 0,
      correctAnswers: 0,
      wrongAttempts: 0,
      questionerPoints: 0,
      earlyMisses: 0,
      topicCorrect: {},
    })),
    questionQueue: [...params.questionQueue],
    usedQuestionIds: [params.questionQueue[0].id],
    currentQuestionIndex: 0,
    currentQuestionNumber: 1,
    currentQuestionerKey: startingQuestioner.key,
    currentResponderKey: startingResponder,
    attemptedKeysForCurrentQuestion: [],
    turnVersion: 1,
    lastRoundSummary: null,
    startedAtMs: params.nowMs ?? Date.now(),
    finishedAtMs: null,
    totalQuestionsCompleted: 0,
    batchGenerationInFlight: false,
    hostKey: params.hostKey ?? active[0].key,
    pausedByHostDisconnect: false,
    hostDisconnectedAtMs: null,
    hostDisconnectDeadlineMs: null,
    endedReason: null,
    lastPresenceEvent: null,
  };
}

export interface JudgeResult {
  nextState: AuthoritativeGameState;
  changed: boolean;
  reason?: string;
}

export function judgeAnswer(
  state: AuthoritativeGameState,
  actorKey: string,
  verdict: 'correct' | 'wrong',
  expectedTurnVersion: number,
  nowMs = Date.now()
): JudgeResult {
  if (state.status !== 'active') {
    return { nextState: state, changed: false, reason: 'Game is not currently active.' };
  }
  if (expectedTurnVersion !== state.turnVersion) {
    return { nextState: state, changed: false, reason: 'Turn already processed (duplicate submission ignored).' };
  }
  if (actorKey !== state.currentQuestionerKey) {
    return { nextState: state, changed: false, reason: 'Only the active questioner can judge this answer.' };
  }

  const currentQuestion = state.questionQueue[state.currentQuestionIndex];
  if (!currentQuestion || !state.currentResponderKey) {
    return { nextState: state, changed: false, reason: 'No active question or responder.' };
  }

  const responderKey = state.currentResponderKey;
  if (state.attemptedKeysForCurrentQuestion.includes(responderKey)) {
    return { nextState: state, changed: false, reason: 'This participant already attempted this question.' };
  }

  const participants = state.participants.map((p) => ({
    ...p,
    topicCorrect: { ...p.topicCorrect },
  }));

  const responder = participants.find((p) => p.key === responderKey && !p.isRemoved);
  const questioner = participants.find((p) => p.key === state.currentQuestionerKey && !p.isRemoved);
  if (!responder || !questioner) {
    return { nextState: state, changed: false, reason: 'Active participant missing.' };
  }

  if (verdict === 'correct') {
    // Award exactly 1 point to the participant who answered correctly
    responder.score += 1;
    responder.correctAnswers += 1;
    responder.topicCorrect[currentQuestion.topicTitle] =
      (responder.topicCorrect[currentQuestion.topicTitle] ?? 0) + 1;

    const summary: LastRoundSummary = {
      questionNumber: state.currentQuestionNumber,
      questionText: currentQuestion.questionText,
      answerText: currentQuestion.answerText,
      explanation: currentQuestion.explanation,
      outcome: 'answered_correctly',
      winnerKey: responder.key,
      winnerName: responder.displayName,
      timestamp: nowMs,
    };

    return advanceToNextQuestion(state, participants, responder.key, summary, nowMs);
  }

  // Wrong answer: 0 points, pass same question to next eligible participant
  responder.wrongAttempts += 1;
  if (state.currentQuestionNumber <= 3) {
    responder.earlyMisses += 1;
  }

  const nextAttempted = [...state.attemptedKeysForCurrentQuestion, responderKey];
  const nextResponderKey = findNextEligibleResponder(
    participants,
    questioner.key,
    responderKey,
    nextAttempted
  );

  if (nextResponderKey) {
    return {
      changed: true,
      nextState: {
        ...state,
        participants,
        currentResponderKey: nextResponderKey,
        attemptedKeysForCurrentQuestion: nextAttempted,
        turnVersion: state.turnVersion + 1,
      },
    };
  }

  // Nobody answered correctly: award 1 point to original questioner and keep them as questioner
  questioner.score += 1;
  questioner.questionerPoints += 1;

  const summary: LastRoundSummary = {
    questionNumber: state.currentQuestionNumber,
    questionText: currentQuestion.questionText,
    answerText: currentQuestion.answerText,
    explanation: currentQuestion.explanation,
    outcome: 'questioner_won',
    winnerKey: questioner.key,
    winnerName: questioner.displayName,
    timestamp: nowMs,
  };

  return advanceToNextQuestion(state, participants, questioner.key, summary, nowMs);
}

function advanceToNextQuestion(
  state: AuthoritativeGameState,
  participants: GameParticipantState[],
  nextQuestionerKey: string,
  summary: LastRoundSummary,
  nowMs: number
): JudgeResult {
  const completedCount = state.totalQuestionsCompleted + 1;
  const fixedLimitReached =
    state.questionMode === 'fixed' &&
    state.targetQuestionCount !== null &&
    completedCount >= state.targetQuestionCount;

  const nextIndex = state.currentQuestionIndex + 1;
  const hasNextQuestion = nextIndex < state.questionQueue.length;

  if (fixedLimitReached || !hasNextQuestion) {
    return {
      changed: true,
      nextState: {
        ...state,
        status: 'finished',
        participants,
        totalQuestionsCompleted: completedCount,
        currentResponderKey: null,
        attemptedKeysForCurrentQuestion: [],
        lastRoundSummary: summary,
        finishedAtMs: nowMs,
        endedReason: 'completed',
        pausedByHostDisconnect: false,
        hostDisconnectDeadlineMs: null,
        turnVersion: state.turnVersion + 1,
      },
    };
  }

  const nextQuestion = state.questionQueue[nextIndex];
  const nextResponderKey = findNextEligibleResponder(
    participants,
    nextQuestionerKey,
    nextQuestionerKey,
    []
  );

  if (!nextResponderKey) {
    return {
      changed: true,
      nextState: {
        ...state,
        status: 'finished',
        participants,
        totalQuestionsCompleted: completedCount,
        currentResponderKey: null,
        attemptedKeysForCurrentQuestion: [],
        lastRoundSummary: summary,
        finishedAtMs: nowMs,
        endedReason: 'insufficient_players',
        pausedByHostDisconnect: false,
        hostDisconnectDeadlineMs: null,
        turnVersion: state.turnVersion + 1,
      },
    };
  }

  return {
    changed: true,
    nextState: {
      ...state,
      participants,
      currentQuestionIndex: nextIndex,
      currentQuestionNumber: state.currentQuestionNumber + 1,
      usedQuestionIds: state.usedQuestionIds.includes(nextQuestion.id)
        ? state.usedQuestionIds
        : [...state.usedQuestionIds, nextQuestion.id],
      currentQuestionerKey: nextQuestionerKey,
      currentResponderKey: nextResponderKey,
      attemptedKeysForCurrentQuestion: [],
      totalQuestionsCompleted: completedCount,
      lastRoundSummary: summary,
      turnVersion: state.turnVersion + 1,
    },
  };
}

export function appendQuestionBatch(
  state: AuthoritativeGameState,
  newQuestions: GameQuestionItem[]
): AuthoritativeGameState {
  const existingIds = new Set(state.questionQueue.map((q) => q.id));
  const uniqueAdditions = newQuestions.filter((q) => !existingIds.has(q.id));
  if (uniqueAdditions.length === 0) {
    return { ...state, batchGenerationInFlight: false };
  }
  return {
    ...state,
    questionQueue: [...state.questionQueue, ...uniqueAdditions],
    batchGenerationInFlight: false,
  };
}

export function needsBatchReplenishment(state: AuthoritativeGameState): boolean {
  if (state.status !== 'active') return false;
  if (state.questionMode !== 'generate_as_we_go') return false;
  if (state.batchGenerationInFlight) return false;
  const remaining = state.questionQueue.length - state.currentQuestionIndex - 1;
  return remaining <= 4;
}

export function removeParticipantFromGame(
  state: AuthoritativeGameState,
  targetKey: string,
  nowMs = Date.now(),
  reason: 'removed' | 'explicit_leave' = 'removed'
): AuthoritativeGameState {
  const target = state.participants.find((p) => p.key === targetKey);
  const participants = state.participants.map((p) =>
    p.key === targetKey ? { ...p, isRemoved: true, isConnected: false } : p
  );
  const active = getActiveParticipants(participants);
  const presenceEvent: PresenceEvent | null = target
    ? {
        id: `${nowMs}_${targetKey}_${reason}`,
        kind: reason,
        participantKey: targetKey,
        displayName: target.displayName,
        timestamp: nowMs,
      }
    : state.lastPresenceEvent ?? null;

  if (state.status !== 'active' && state.status !== 'paused') {
    return { ...state, participants, lastPresenceEvent: presenceEvent };
  }

  if (active.length < 2) {
    return {
      ...state,
      status: 'finished',
      participants,
      currentResponderKey: null,
      finishedAtMs: nowMs,
      endedReason: 'insufficient_players',
      pausedByHostDisconnect: false,
      hostDisconnectDeadlineMs: null,
      lastPresenceEvent: presenceEvent,
      turnVersion: state.turnVersion + 1,
    };
  }

  let nextQuestionerKey = state.currentQuestionerKey;
  let nextResponderKey = state.currentResponderKey;
  let nextAttempted = state.attemptedKeysForCurrentQuestion.filter((k) => k !== targetKey);

  if (targetKey === state.currentQuestionerKey) {
    // Pass questioner role to next active participant and restart responder selection for current question
    nextQuestionerKey = active[0].key;
    nextAttempted = [];
    nextResponderKey = findNextEligibleResponder(participants, nextQuestionerKey, nextQuestionerKey, []);
  } else if (targetKey === state.currentResponderKey && nextQuestionerKey) {
    nextResponderKey = findNextEligibleResponder(
      participants,
      nextQuestionerKey,
      targetKey,
      nextAttempted
    );
    if (!nextResponderKey) {
      // Everyone remaining has already attempted -> questioner earns the point
      const q = participants.find((p) => p.key === nextQuestionerKey);
      const currentQuestion = state.questionQueue[state.currentQuestionIndex];
      if (q && currentQuestion) {
        q.score += 1;
        q.questionerPoints += 1;
        const summary: LastRoundSummary = {
          questionNumber: state.currentQuestionNumber,
          questionText: currentQuestion.questionText,
          answerText: currentQuestion.answerText,
          explanation: currentQuestion.explanation,
          outcome: 'questioner_won',
          winnerKey: q.key,
          winnerName: q.displayName,
          timestamp: nowMs,
        };
        const advanced = advanceToNextQuestion(state, participants, q.key, summary, nowMs).nextState;
        return { ...advanced, lastPresenceEvent: presenceEvent };
      }
    }
  }

  return {
    ...state,
    participants,
    currentQuestionerKey: nextQuestionerKey,
    currentResponderKey: nextResponderKey,
    attemptedKeysForCurrentQuestion: nextAttempted,
    lastPresenceEvent: presenceEvent,
    turnVersion: state.turnVersion + 1,
  };
}

export function markParticipantConnection(
  state: AuthoritativeGameState,
  participantKey: string,
  isConnected: boolean,
  isHost: boolean,
  nowMs = Date.now(),
  timeoutMs = HOST_DISCONNECT_TIMEOUT_MS
): { nextState: AuthoritativeGameState; changed: boolean } {
  if (state.status === 'finished') {
    return { nextState: state, changed: false };
  }

  const target = state.participants.find((p) => p.key === participantKey && !p.isRemoved);
  if (!target) {
    return { nextState: state, changed: false };
  }

  const alreadyAtTargetState =
    target.isConnected === isConnected &&
    (!isHost ||
      (isConnected
        ? !state.pausedByHostDisconnect && !state.hostDisconnectDeadlineMs
        : Boolean(state.hostDisconnectDeadlineMs)));

  if (alreadyAtTargetState) {
    return { nextState: state, changed: false };
  }

  const participants = state.participants.map((p) =>
    p.key === participantKey ? { ...p, isConnected } : p
  );

  if (isHost && !isConnected) {
    const shouldPause = state.status === 'active';
    const hostDisconnectedAtMs = state.hostDisconnectedAtMs ?? nowMs;
    const hostDisconnectDeadlineMs = state.hostDisconnectDeadlineMs ?? nowMs + timeoutMs;
    return {
      changed: true,
      nextState: {
        ...state,
        status: shouldPause ? 'paused' : state.status,
        participants,
        pausedByHostDisconnect: shouldPause ? true : Boolean(state.pausedByHostDisconnect),
        hostDisconnectedAtMs,
        hostDisconnectDeadlineMs,
        lastPresenceEvent: {
          id: `${nowMs}_${participantKey}_host_left`,
          kind: 'host_left',
          participantKey,
          displayName: target.displayName,
          timestamp: nowMs,
        },
        turnVersion: shouldPause ? state.turnVersion + 1 : state.turnVersion,
      },
    };
  }

  if (isHost && isConnected) {
    const shouldResume = state.status === 'paused' && Boolean(state.pausedByHostDisconnect);
    return {
      changed: true,
      nextState: {
        ...state,
        status: shouldResume ? 'active' : state.status,
        participants,
        pausedByHostDisconnect: false,
        hostDisconnectedAtMs: null,
        hostDisconnectDeadlineMs: null,
        lastPresenceEvent: {
          id: `${nowMs}_${participantKey}_host_rejoined`,
          kind: 'host_rejoined',
          participantKey,
          displayName: target.displayName,
          timestamp: nowMs,
        },
        turnVersion: shouldResume ? state.turnVersion + 1 : state.turnVersion,
      },
    };
  }

  const kind: PresenceEventKind = isConnected ? 'rejoined' : 'left';
  return {
    changed: true,
    nextState: {
      ...state,
      participants,
      lastPresenceEvent: {
        id: `${nowMs}_${participantKey}_${kind}`,
        kind,
        participantKey,
        displayName: target.displayName,
        timestamp: nowMs,
      },
    },
  };
}

export function expireHostDisconnect(
  state: AuthoritativeGameState,
  nowMs = Date.now()
): { nextState: AuthoritativeGameState; expired: boolean } {
  if (state.status === 'finished') {
    return { nextState: state, expired: false };
  }
  if (!state.hostDisconnectDeadlineMs || nowMs < state.hostDisconnectDeadlineMs) {
    return { nextState: state, expired: false };
  }

  const hostParticipant = state.participants.find(
    (p) => (state.hostKey ? p.key === state.hostKey : p.seatOrder === 0)
  );

  return {
    expired: true,
    nextState: {
      ...state,
      status: 'finished',
      currentResponderKey: null,
      pausedByHostDisconnect: false,
      hostDisconnectDeadlineMs: null,
      finishedAtMs: nowMs,
      endedReason: 'host_timeout',
      lastPresenceEvent: {
        id: `${nowMs}_host_timeout`,
        kind: 'host_timeout',
        participantKey: state.hostKey ?? hostParticipant?.key ?? 'host',
        displayName: hostParticipant?.displayName ?? 'Host',
        timestamp: nowMs,
      },
      turnVersion: state.turnVersion + 1,
    },
  };
}

export function projectStateForParticipant(
  state: AuthoritativeGameState,
  viewerKey: string | null
): ProjectedGameView {
  const viewerRecord = viewerKey ? state.participants.find((p) => p.key === viewerKey) : null;
  const isViewerRemoved = Boolean(viewerRecord?.isRemoved);
  const isViewerQuestioner = Boolean(viewerKey && !isViewerRemoved && state.currentQuestionerKey === viewerKey);
  const isViewerResponder = Boolean(viewerKey && !isViewerRemoved && state.currentResponderKey === viewerKey);
  const rawQuestion =
    state.status === 'active' || state.status === 'paused'
      ? state.questionQueue[state.currentQuestionIndex] ?? null
      : null;

  let currentQuestion: PublicQuestionView | null = null;
  if (rawQuestion) {
    currentQuestion = {
      id: rawQuestion.id,
      topicId: rawQuestion.topicId,
      topicTitle: rawQuestion.topicTitle,
      subtopic: rawQuestion.subtopic,
      lectureRef: rawQuestion.lectureRef,
      difficulty: rawQuestion.difficulty,
      questionText: rawQuestion.questionText,
    };
    // STRICT PRIVACY: Only the active questioner ever receives the answer payload
    if (isViewerQuestioner) {
      currentQuestion.privateAnswerText = rawQuestion.answerText;
      currentQuestion.privateExplanation = rawQuestion.explanation;
    }
  }

  const remainingPreparedCount = Math.max(0, state.questionQueue.length - state.currentQuestionIndex);

  return {
    status: state.status,
    questionMode: state.questionMode,
    targetQuestionCount: state.targetQuestionCount,
    participants: state.participants.filter((p) => !p.isRemoved),
    currentQuestionNumber: state.currentQuestionNumber,
    preparedQuestionsCount: state.questionQueue.length,
    remainingPreparedCount,
    currentQuestionerKey: state.currentQuestionerKey,
    currentResponderKey: state.currentResponderKey,
    attemptedKeysForCurrentQuestion: state.attemptedKeysForCurrentQuestion,
    turnVersion: state.turnVersion,
    currentQuestion,
    lastRoundSummary: state.lastRoundSummary,
    startedAtMs: state.startedAtMs,
    finishedAtMs: state.finishedAtMs,
    totalQuestionsCompleted: state.totalQuestionsCompleted,
    isViewerQuestioner,
    isViewerResponder,
    isViewerRemoved,
    hostKey: state.hostKey ?? null,
    pausedByHostDisconnect: Boolean(state.pausedByHostDisconnect),
    hostDisconnectedAtMs: state.hostDisconnectedAtMs ?? null,
    hostDisconnectDeadlineMs: state.hostDisconnectDeadlineMs ?? null,
    endedReason: state.endedReason ?? null,
    lastPresenceEvent: state.lastPresenceEvent ?? null,
  };
}

export function computeRankings(participants: GameParticipantState[]): GameParticipantState[] {
  return [...participants]
    .filter((p) => !p.isRemoved)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctAnswers !== a.correctAnswers) return b.correctAnswers - a.correctAnswers;
      if (a.wrongAttempts !== b.wrongAttempts) return a.wrongAttempts - b.wrongAttempts;
      return a.seatOrder - b.seatOrder;
    });
}

export function computeGameAwards(state: AuthoritativeGameState): ComputedAward[] {
  const ranked = computeRankings(state.participants);
  const earned: ComputedAward[] = [];

  if (ranked[0] && ranked[0].score > 0) {
    earned.push({
      participantKey: ranked[0].key,
      awardCode: 'champion',
      title: 'Champion',
      description: 'Finished 1st place in a CSC 103 multiplayer match.',
      tier: 'gold',
    });
  }
  if (ranked[1] && ranked[1].score > 0) {
    earned.push({
      participantKey: ranked[1].key,
      awardCode: 'silver_performer',
      title: 'Silver Performer',
      description: 'Finished 2nd place on the podium.',
      tier: 'silver',
    });
  }
  if (ranked[2] && ranked[2].score > 0) {
    earned.push({
      participantKey: ranked[2].key,
      awardCode: 'bronze_performer',
      title: 'Bronze Performer',
      description: 'Finished 3rd place on the podium.',
      tier: 'bronze',
    });
  }

  for (let i = 0; i < ranked.length; i++) {
    const p = ranked[i];
    if (p.correctAnswers >= 2 && p.wrongAttempts === 0) {
      earned.push({
        participantKey: p.key,
        awardCode: 'perfect_round',
        title: 'Perfect Round',
        description: 'Answered every attempted question correctly without a single miss.',
        tier: 'gold',
      });
    }
    if (p.earlyMisses >= 1 && p.score >= 2 && i <= 1) {
      earned.push({
        participantKey: p.key,
        awardCode: 'comeback',
        title: 'Comeback Kid',
        description: 'Recovered from an early miss to finish in the top 2.',
        tier: 'special',
      });
    }
    if (p.questionerPoints >= 2) {
      earned.push({
        participantKey: p.key,
        awardCode: 'stump_master',
        title: 'Questioner Ace',
        description: 'Stumped the room multiple times as the active questioner.',
        tier: 'special',
      });
    }
    const topTopic = Object.entries(p.topicCorrect).find(([, count]) => count >= 3);
    if (topTopic) {
      earned.push({
        participantKey: p.key,
        awardCode: `topic_expert_${topTopic[0].toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        title: `Topic Expert: ${topTopic[0]}`,
        description: `Answered ${topTopic[1]} questions correctly in ${topTopic[0]}.`,
        tier: 'special',
      });
    }
  }

  return earned;
}

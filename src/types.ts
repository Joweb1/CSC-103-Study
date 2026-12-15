export type MainTab = 'home' | 'decks' | 'leaderboard' | 'profile' | 'play' | 'cbt' | 'saved' | 'admin';

export interface CourseTopic {
  id: number;
  courseId: number;
  lectureId: number | null;
  slug: string;
  title: string;
  subtopic: string;
  description: string;
  accentColor: string;
  illustrationKey: string;
  estimatedMinutes: number;
  isNew: boolean;
  cardCount: number;
  knownCount: number;
  savedCount: number;
  completionPct: number;
}

export interface FlashcardItem {
  id: number;
  topicId: number;
  topicTitle: string;
  subtopic: string;
  lectureRef: string;
  sourceDocument: string;
  sourcePage: string;
  difficulty: string;
  questionText: string;
  answerText: string;
  explanation: string;
  options: string[];
  correctOptionIndex: number;
  userStatus?: 'known' | 'needs_revision' | null;
  saved?: boolean;
}

export interface UserAccount {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
}

export interface AuthState {
  loading: boolean;
  authenticated: boolean;
  user: UserAccount | null;
  isSuperAdmin: boolean;
  emailVerified: boolean;
  claimableGuestSessionsCount: number;
}

export interface PublicRoomSummary {
  id: number;
  code: string;
  name: string;
  visibility: 'public' | 'private';
  hostUserId: number | null;
  hostDisplayName: string;
  topicIds: number[];
  questionMode: 'fixed' | 'generate_as_we_go';
  targetQuestionCount: number | null;
  maxParticipants: number;
  status: 'lobby' | 'active' | 'paused' | 'finished';
  hasPin: boolean;
  participantCount?: number;
}

export interface GameParticipantView {
  key: string;
  userId: number | null;
  guestIdentityId: number | null;
  displayName: string;
  seatOrder: number;
  score: number;
  correctAnswers: number;
  wrongAttempts: number;
  questionerPoints: number;
  isReady: boolean;
  isConnected: boolean;
  isRemoved: boolean;
}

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

export interface ActiveMatchResumeInfo {
  code: string;
  name: string;
  status: 'lobby' | 'active' | 'paused';
  participantKey: string;
  guestToken: string | null;
  isHost: boolean;
  hostDisplayName: string;
  participantCount: number;
  currentQuestionNumber: number;
  pausedByHostDisconnect: boolean;
  hostDisconnectDeadlineMs: number | null;
}

export interface ProjectedGameState {
  status: 'lobby' | 'active' | 'paused' | 'finished';
  questionMode: 'fixed' | 'generate_as_we_go';
  targetQuestionCount: number | null;
  participants: GameParticipantView[];
  currentQuestionNumber: number;
  preparedQuestionsCount: number;
  remainingPreparedCount: number;
  currentQuestionerKey: string | null;
  currentResponderKey: string | null;
  attemptedKeysForCurrentQuestion: string[];
  turnVersion: number;
  currentQuestion: {
    id: number;
    topicId: number;
    topicTitle: string;
    subtopic: string;
    lectureRef: string;
    difficulty: string;
    questionText: string;
    privateAnswerText?: string;
    privateExplanation?: string;
  } | null;
  lastRoundSummary: {
    questionNumber: number;
    questionText: string;
    answerText: string;
    explanation: string;
    outcome: 'answered_correctly' | 'questioner_won' | 'skipped';
    winnerKey: string | null;
    winnerName: string | null;
    timestamp: number;
  } | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  totalQuestionsCompleted: number;
  isViewerQuestioner: boolean;
  isViewerResponder: boolean;
  isViewerRemoved?: boolean;
  hostKey?: string | null;
  pausedByHostDisconnect?: boolean;
  hostDisconnectedAtMs?: number | null;
  hostDisconnectDeadlineMs?: number | null;
  endedReason?: GameEndReason | null;
  lastPresenceEvent?: PresenceEvent | null;
}

export interface AwardRecord {
  id?: number;
  participantKey?: string;
  awardCode: string;
  title: string;
  description: string;
  tier: 'gold' | 'silver' | 'bronze' | 'special';
  sourceType?: string;
  sourceId?: string;
  earnedAt?: string;
}

export interface OfflineCbtResult {
  id: string;
  title: string;
  mode: 'individual' | 'group';
  score: number;
  totalQuestions: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  topicBreakdown: Array<{ topicId: number; topicTitle: string; correct: number; total: number; percentage: number }>;
  completedAt: number;
  synced: boolean;
}

export interface OfflineGameResult {
  id: string;
  roomCode: string;
  roomName: string;
  rank: number;
  score: number;
  correctAnswers: number;
  wrongAttempts: number;
  totalPlayers: number;
  awardsEarned: string[];
  completedAt: number;
}

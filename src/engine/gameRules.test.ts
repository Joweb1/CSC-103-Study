import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendQuestionBatch,
  computeGameAwards,
  createInitialGameState,
  expireHostDisconnect,
  HOST_DISCONNECT_TIMEOUT_MS,
  judgeAnswer,
  markParticipantConnection,
  needsBatchReplenishment,
  projectStateForParticipant,
  removeParticipantFromGame,
  type GameParticipantState,
  type GameQuestionItem,
} from './gameRules';
import { gradeCbtSubmission, rankGroupCbtSubmissions } from './cbtRules';
import { computeSimilarityHash, findNearDuplicate, jaccardSimilarity } from './similarity';

function makeParticipants(count = 3): GameParticipantState[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `p${i + 1}`,
    userId: i === 0 ? 1 : null,
    guestIdentityId: i === 0 ? null : i + 10,
    displayName: `Player ${i + 1}`,
    seatOrder: i,
    score: 0,
    correctAnswers: 0,
    wrongAttempts: 0,
    questionerPoints: 0,
    earlyMisses: 0,
    topicCorrect: {},
    isReady: true,
    isConnected: true,
    isRemoved: false,
  }));
}

function makeQuestions(count = 10): GameQuestionItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    topicId: 1,
    topicTitle: 'Number Systems',
    subtopic: 'Binary',
    lectureRef: 'Lecture 1',
    difficulty: 'medium',
    questionText: `Question ${i + 1}: What is ${i + 1} in binary?`,
    answerText: `Answer ${(i + 1).toString(2)}`,
    explanation: `Binary conversion of ${i + 1}.`,
  }));
}

test('private answer is ONLY projected to the active questioner', () => {
  const state = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
  });

  const qView = projectStateForParticipant(state, 'p1');
  const responderView = projectStateForParticipant(state, 'p2');
  const spectatorView = projectStateForParticipant(state, 'p3');

  assert.equal(qView.isViewerQuestioner, true);
  assert.equal(qView.currentQuestion?.privateAnswerText, 'Answer 1');
  assert.equal(responderView.isViewerResponder, true);
  assert.equal(responderView.currentQuestion?.privateAnswerText, undefined);
  assert.equal(spectatorView.currentQuestion?.privateAnswerText, undefined);
});

test('correct answer awards exactly 1 point and transfers questioner role', () => {
  const state = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
  });

  // Non-questioner cannot judge
  const unauthorized = judgeAnswer(state, 'p2', 'correct', state.turnVersion);
  assert.equal(unauthorized.changed, false);

  // Questioner p1 marks p2 correct
  const res = judgeAnswer(state, 'p1', 'correct', state.turnVersion);
  assert.equal(res.changed, true);
  assert.equal(res.nextState.participants.find((p) => p.key === 'p2')?.score, 1);
  assert.equal(res.nextState.currentQuestionerKey, 'p2');
  assert.equal(res.nextState.currentResponderKey, 'p3');
  assert.equal(res.nextState.currentQuestionNumber, 2);

  // Duplicate button press with stale turnVersion is rejected idempotently
  const dup = judgeAnswer(res.nextState, 'p1', 'correct', state.turnVersion);
  assert.equal(dup.changed, false);
});

test('wrong answer passes same question; nobody answering awards questioner 1 point and keeps them questioner', () => {
  const state = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'generate_as_we_go',
    targetQuestionCount: null,
  });

  // p1 asks p2 -> wrong
  const step1 = judgeAnswer(state, 'p1', 'wrong', state.turnVersion);
  assert.equal(step1.changed, true);
  assert.equal(step1.nextState.currentQuestionerKey, 'p1');
  assert.equal(step1.nextState.currentResponderKey, 'p3');
  assert.equal(step1.nextState.currentQuestionNumber, 1);
  assert.deepEqual(step1.nextState.attemptedKeysForCurrentQuestion, ['p2']);

  // p1 asks p3 -> wrong -> nobody answered -> p1 gets 1 point and stays questioner on Q2
  const step2 = judgeAnswer(step1.nextState, 'p1', 'wrong', step1.nextState.turnVersion);
  assert.equal(step2.changed, true);
  assert.equal(step2.nextState.participants.find((p) => p.key === 'p1')?.score, 1);
  assert.equal(step2.nextState.participants.find((p) => p.key === 'p1')?.questionerPoints, 1);
  assert.equal(step2.nextState.currentQuestionerKey, 'p1');
  assert.equal(step2.nextState.currentResponderKey, 'p2');
  assert.equal(step2.nextState.currentQuestionNumber, 2);
});

test('generate-as-we-go replenishment triggers when remaining queue <= 4 and appends unique batches', () => {
  let state = createInitialGameState({
    participants: makeParticipants(2),
    questionQueue: makeQuestions(6),
    questionMode: 'generate_as_we_go',
    targetQuestionCount: null,
  });

  assert.equal(needsBatchReplenishment(state), false);
  state = judgeAnswer(state, state.currentQuestionerKey!, 'correct', state.turnVersion).nextState;
  assert.equal(needsBatchReplenishment(state), true);

  const appended = appendQuestionBatch(state, [
    ...makeQuestions(6), // duplicates ignored
    {
      id: 101,
      topicId: 1,
      topicTitle: 'Logic Gates',
      subtopic: 'NAND',
      lectureRef: 'Lecture 2',
      difficulty: 'medium',
      questionText: 'What makes NAND a universal gate?',
      answerText: 'Any Boolean function can be constructed using only NAND gates.',
      explanation: 'NAND gates can implement NOT, AND, and OR.',
    },
  ]);
  assert.equal(appended.questionQueue.length, 7);
});

test('removing active responder passes cleanly without breaking turn order', () => {
  const state = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
  });

  const next = removeParticipantFromGame(state, 'p2');
  assert.equal(next.status, 'active');
  assert.equal(next.currentQuestionerKey, 'p1');
  assert.equal(next.currentResponderKey, 'p3');
});

test('awards reflect real performance', () => {
  let state = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(3),
    questionMode: 'fixed',
    targetQuestionCount: 3,
  });
  state = judgeAnswer(state, 'p1', 'correct', state.turnVersion).nextState; // p2 scores 1, becomes Q
  state = judgeAnswer(state, 'p2', 'wrong', state.turnVersion).nextState; // p3 misses
  state = judgeAnswer(state, 'p2', 'correct', state.turnVersion).nextState; // p1 scores 1, becomes Q
  state = judgeAnswer(state, 'p1', 'correct', state.turnVersion).nextState; // p2 scores 2 -> game finishes

  assert.equal(state.status, 'finished');
  const awards = computeGameAwards(state);
  assert.ok(awards.some((a) => a.participantKey === 'p2' && a.awardCode === 'champion'));
  assert.ok(awards.some((a) => a.participantKey === 'p2' && a.awardCode === 'perfect_round'));
  assert.ok(awards.some((a) => a.participantKey === 'p1' && a.awardCode === 'silver_performer'));
});

test('CBT grading and group leaderboard tie-breaker by completion time', () => {
  const graded = gradeCbtSubmission(
    [
      {
        id: 1,
        topicId: 10,
        topicTitle: 'Binary',
        questionText: '2 + 2?',
        options: ['3', '4', '5', '6'],
        correctOptionIndex: 1,
        explanation: '4',
        lectureRef: 'L1',
      },
      {
        id: 2,
        topicId: 20,
        topicTitle: 'CPU',
        questionText: 'ALU stands for?',
        options: ['Arithmetic Logic Unit', 'Array Line Unit', 'Analog Logic Unit', 'Auto Load Unit'],
        correctOptionIndex: 0,
        explanation: 'Arithmetic Logic Unit',
        lectureRef: 'L2',
      },
    ],
    { '1': 1 }
  );

  assert.equal(graded.correctCount, 1);
  assert.equal(graded.unansweredCount, 1);
  assert.equal(graded.percentage, 50);

  const ranked = rankGroupCbtSubmissions([
    { id: 1, displayName: 'Slower', score: 8, totalQuestions: 10, percentage: 80, correctCount: 8, incorrectCount: 2, unansweredCount: 0, durationSeconds: 240, isSubmitted: true },
    { id: 2, displayName: 'Faster', score: 8, totalQuestions: 10, percentage: 80, correctCount: 8, incorrectCount: 2, unansweredCount: 0, durationSeconds: 180, isSubmitted: true },
    { id: 3, displayName: 'Top', score: 9, totalQuestions: 10, percentage: 90, correctCount: 9, incorrectCount: 1, unansweredCount: 0, durationSeconds: 300, isSubmitted: true },
  ]);

  assert.deepEqual(
    ranked.map((r) => r.displayName),
    ['Top', 'Faster', 'Slower']
  );
});

test('similarity hash and near-duplicate detection', () => {
  const h1 = computeSimilarityHash('What is the Von Neumann architecture?');
  const h2 = computeSimilarityHash('  what is the von neumann architecture?! ');
  assert.equal(h1, h2);
  assert.ok(jaccardSimilarity('Define Von Neumann computer architecture', 'Define the Von Neumann architecture of a computer') > 0.7);
  const dup = findNearDuplicate('What is the role of the Arithmetic Logic Unit in a CPU?', [
    { id: 7, questionText: 'What is the role of the Arithmetic Logic Unit inside a CPU?' },
  ]);
  assert.equal(dup?.id, 7);
});

test('non-host disconnect marks offline with presence event and reconnect restores online without pausing game', () => {
  const base = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
    hostKey: 'p1',
    nowMs: 1_000,
  });

  const leftRes = markParticipantConnection(base, 'p2', false, false, 2_000);
  assert.equal(leftRes.changed, true);
  assert.equal(leftRes.nextState.status, 'active');
  assert.equal(leftRes.nextState.participants.find((p) => p.key === 'p2')?.isConnected, false);
  assert.equal(leftRes.nextState.lastPresenceEvent?.kind, 'left');
  assert.equal(leftRes.nextState.lastPresenceEvent?.displayName, 'Player 2');

  const rejoinRes = markParticipantConnection(leftRes.nextState, 'p2', true, false, 5_000);
  assert.equal(rejoinRes.changed, true);
  assert.equal(rejoinRes.nextState.participants.find((p) => p.key === 'p2')?.isConnected, true);
  assert.equal(rejoinRes.nextState.lastPresenceEvent?.kind, 'rejoined');
});

test('host disconnect auto-pauses active match with 10-minute deadline and host rejoin auto-resumes', () => {
  const base = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
    hostKey: 'p1',
    nowMs: 10_000,
  });

  const hostLeft = markParticipantConnection(base, 'p1', false, true, 20_000);
  assert.equal(hostLeft.changed, true);
  assert.equal(hostLeft.nextState.status, 'paused');
  assert.equal(hostLeft.nextState.pausedByHostDisconnect, true);
  assert.equal(hostLeft.nextState.hostDisconnectDeadlineMs, 20_000 + HOST_DISCONNECT_TIMEOUT_MS);
  assert.equal(hostLeft.nextState.lastPresenceEvent?.kind, 'host_left');

  // Cannot expire before 10 minutes
  const earlyCheck = expireHostDisconnect(hostLeft.nextState, 20_000 + HOST_DISCONNECT_TIMEOUT_MS - 1);
  assert.equal(earlyCheck.expired, false);

  // Host rejoins before deadline -> auto-resumes active game and clears countdown
  const hostBack = markParticipantConnection(hostLeft.nextState, 'p1', true, true, 50_000);
  assert.equal(hostBack.changed, true);
  assert.equal(hostBack.nextState.status, 'active');
  assert.equal(hostBack.nextState.pausedByHostDisconnect, false);
  assert.equal(hostBack.nextState.hostDisconnectDeadlineMs, null);
  assert.equal(hostBack.nextState.lastPresenceEvent?.kind, 'host_rejoined');
});

test('host disconnect expires and finishes game after 10-minute countdown', () => {
  const base = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
    hostKey: 'p1',
    nowMs: 10_000,
  });

  const hostLeft = markParticipantConnection(base, 'p1', false, true, 20_000).nextState;
  const expired = expireHostDisconnect(hostLeft, 20_000 + HOST_DISCONNECT_TIMEOUT_MS);
  assert.equal(expired.expired, true);
  assert.equal(expired.nextState.status, 'finished');
  assert.equal(expired.nextState.endedReason, 'host_timeout');
  assert.equal(expired.nextState.lastPresenceEvent?.kind, 'host_timeout');
});

test('removing a player records removal presence event and projects isViewerRemoved to that player', () => {
  const base = createInitialGameState({
    participants: makeParticipants(3),
    questionQueue: makeQuestions(5),
    questionMode: 'fixed',
    targetQuestionCount: 5,
    hostKey: 'p1',
    nowMs: 10_000,
  });

  const afterRemove = removeParticipantFromGame(base, 'p2', 12_000, 'removed');
  assert.equal(afterRemove.status, 'active');
  assert.equal(afterRemove.lastPresenceEvent?.kind, 'removed');
  const removedView = projectStateForParticipant(afterRemove, 'p2');
  assert.equal(removedView.isViewerRemoved, true);
  const remainingView = projectStateForParticipant(afterRemove, 'p3');
  assert.equal(remainingView.isViewerRemoved, false);
});

export interface CbtQuestionForGrading {
  id: number;
  topicId: number;
  topicTitle: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  lectureRef: string;
}

export interface TopicPerformance {
  topicId: number;
  topicTitle: string;
  correct: number;
  total: number;
  percentage: number;
}

export interface CbtGradeResult {
  score: number;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  percentage: number;
  topicBreakdown: TopicPerformance[];
  detailedReview: Array<{
    questionId: number;
    questionText: string;
    topicTitle: string;
    lectureRef: string;
    options: string[];
    selectedOptionIndex: number | null;
    correctOptionIndex: number;
    isCorrect: boolean;
    explanation: string;
  }>;
}

export function gradeCbtSubmission(
  questions: CbtQuestionForGrading[],
  answers: Record<string, number>
): CbtGradeResult {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  const topicMap = new Map<number, { topicId: number; topicTitle: string; correct: number; total: number }>();

  const detailedReview = questions.map((q) => {
    const rawSelection = answers[String(q.id)];
    const selectedOptionIndex =
      typeof rawSelection === 'number' && Number.isInteger(rawSelection) && rawSelection >= 0 && rawSelection < q.options.length
        ? rawSelection
        : null;

    const isCorrect = selectedOptionIndex !== null && selectedOptionIndex === q.correctOptionIndex;

    if (selectedOptionIndex === null) {
      unansweredCount += 1;
    } else if (isCorrect) {
      correctCount += 1;
    } else {
      incorrectCount += 1;
    }

    const existing = topicMap.get(q.topicId) ?? {
      topicId: q.topicId,
      topicTitle: q.topicTitle,
      correct: 0,
      total: 0,
    };
    existing.total += 1;
    if (isCorrect) existing.correct += 1;
    topicMap.set(q.topicId, existing);

    return {
      questionId: q.id,
      questionText: q.questionText,
      topicTitle: q.topicTitle,
      lectureRef: q.lectureRef,
      options: q.options,
      selectedOptionIndex,
      correctOptionIndex: q.correctOptionIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const totalQuestions = questions.length;
  const percentage = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const topicBreakdown: TopicPerformance[] = Array.from(topicMap.values()).map((t) => ({
    ...t,
    percentage: t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0,
  }));

  return {
    score: correctCount,
    totalQuestions,
    correctCount,
    incorrectCount,
    unansweredCount,
    percentage,
    topicBreakdown,
    detailedReview,
  };
}

export interface GroupCbtLeaderboardEntry {
  id: number;
  displayName: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  durationSeconds: number;
  isSubmitted: boolean;
}

export function rankGroupCbtSubmissions(
  entries: GroupCbtLeaderboardEntry[]
): Array<GroupCbtLeaderboardEntry & { rank: number }> {
  const sorted = [...entries].sort((a, b) => {
    if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.durationSeconds !== b.durationSeconds) return a.durationSeconds - b.durationSeconds;
    return a.displayName.localeCompare(b.displayName);
  });

  return sorted.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

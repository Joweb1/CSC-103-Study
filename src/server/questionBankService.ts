import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { courses, knowledgeChunks, questions, topics } from '../db/schema.ts';
import type { GameQuestionItem } from '../engine/gameRules.ts';
import { computeSimilarityHash, findNearDuplicate } from '../engine/similarity.ts';
import { generateGroundedQuestionsBatch } from './aiService.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function generateAndStoreQuestionBatch(params: {
  courseId: number;
  topicId?: number;
  topicIds?: number[];
  allTopics?: boolean;
  count: number;
  targetUsage: 'game' | 'cbt' | 'flashcard';
  autoApproveValidated?: boolean;
}) {
  const [course] = await db.select().from(courses).where(eq(courses.id, params.courseId)).limit(1);
  if (!course) throw new Error('Course not found');

  const courseTopics = await db.select().from(topics).where(eq(topics.courseId, params.courseId));
  if (courseTopics.length === 0) {
    throw new Error('No topics available in course knowledge base.');
  }

  const requestedIds = (params.topicIds ?? []).filter((id) => Number.isFinite(id) && id > 0);
  const isMultiTopic = Boolean(params.allTopics) || requestedIds.length > 1;
  const activeTopics = params.allTopics
    ? courseTopics
    : requestedIds.length > 0
      ? courseTopics.filter((t) => requestedIds.includes(t.id))
      : params.topicId
        ? courseTopics.filter((t) => t.id === params.topicId)
        : [courseTopics[Math.floor(Math.random() * courseTopics.length)]];

  const effectiveTopics = activeTopics.length > 0 ? activeTopics : courseTopics;
  const primaryTopic = effectiveTopics[0];
  const effectiveTopicIds = effectiveTopics.map((t) => t.id);

  const chunks = await db
    .select()
    .from(knowledgeChunks)
    .where(and(eq(knowledgeChunks.courseId, params.courseId), inArray(knowledgeChunks.topicId, effectiveTopicIds)))
    .limit(isMultiTopic ? 18 : 12);

  const fallbackChunks =
    chunks.length > 0
      ? chunks
      : await db.select().from(knowledgeChunks).where(eq(knowledgeChunks.courseId, params.courseId)).limit(12);

  const topicTitleMap = new Map(effectiveTopics.map((t) => [t.id, t.title]));
  const knowledgeContext = fallbackChunks
    .map((c) => {
      const tName = c.topicId ? topicTitleMap.get(c.topicId) : undefined;
      return `[${tName ? `${tName} · ` : ''}${c.heading} | p.${c.sourcePage}]\n${c.content}`;
    })
    .join('\n\n');

  const existing = await db
    .select({ id: questions.id, questionText: questions.questionText, similarityHash: questions.similarityHash })
    .from(questions)
    .where(eq(questions.courseId, params.courseId))
    .limit(200);

  const combinedTopicTitle = isMultiTopic
    ? effectiveTopics.length === courseTopics.length
      ? `All CSC 103 Subjects (${effectiveTopics.map((t) => t.title).join(', ')})`
      : effectiveTopics.map((t) => t.title).join(', ')
    : primaryTopic.title;

  const generated = await generateGroundedQuestionsBatch({
    courseCode: course.code,
    topicTitle: combinedTopicTitle,
    lectureRef: isMultiTopic ? 'All Selected CSC 103 Topics' : `Topic: ${primaryTopic.title}`,
    sourceDocument: 'CSC 103 Knowledge Base',
    knowledgeContext: knowledgeContext || effectiveTopics.map((t) => `${t.title}: ${t.description}`).join('\n'),
    existingQuestionSamples: existing.map((e) => e.questionText),
    count: params.count,
    targetUsage: params.targetUsage,
  });

  const existingHashes = new Set(existing.map((e) => e.similarityHash));
  const insertedRows = [];

  for (let i = 0; i < generated.items.length; i++) {
    const item = generated.items[i];
    const hash = computeSimilarityHash(item.questionText);
    if (existingHashes.has(hash)) continue;
    const nearDup = findNearDuplicate(item.questionText, existing);
    if (nearDup && nearDup.similarity >= 0.85) continue;

    // Match generated card to the closest selected topic when generating across multiple subjects
    let assignedTopic = primaryTopic;
    if (isMultiTopic && effectiveTopics.length > 1) {
      const hay = `${item.subtopic ?? ''} ${item.questionText} ${item.explanation}`.toLowerCase();
      const matched = effectiveTopics.find((t) => {
        const keywords = t.title
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4);
        return keywords.some((kw) => hay.includes(kw));
      });
      assignedTopic = matched ?? effectiveTopics[i % effectiveTopics.length];
    }

    existingHashes.add(hash);
    const approvalStatus =
      params.autoApproveValidated && !item.needsReview && !nearDup ? 'approved' : 'pending_review';

    const [inserted] = await db
      .insert(questions)
      .values({
        courseId: params.courseId,
        topicId: assignedTopic.id,
        subtopic: item.subtopic || assignedTopic.subtopic,
        lectureRef: `Topic: ${assignedTopic.title}`,
        sourceDocument: `AI Grounded (${generated.provider}/${generated.model})`,
        sourcePage: item.sourcePage || 'KB',
        questionText: item.questionText.trim(),
        answerText: item.answerText.trim(),
        explanation: item.explanation.trim(),
        optionsJson: item.options,
        correctOptionIndex: item.correctOptionIndex,
        difficulty: item.difficulty || 'medium',
        questionType: item.questionType || 'mcq',
        creationMethod: 'ai_generated',
        approvalStatus,
        similarityHash: hash,
        duplicateNotes: nearDup
          ? `Similar (${Math.round(nearDup.similarity * 100)}%) to Q#${nearDup.id}`
          : item.reviewReason ?? null,
      })
      .returning();

    insertedRows.push({ ...inserted, topicTitle: assignedTopic.title });
    existing.push({ id: inserted.id, questionText: inserted.questionText, similarityHash: hash });
  }

  return {
    inserted: insertedRows,
    provider: generated.provider,
    model: generated.model,
  };
}

export async function selectMixedQuestions(params: {
  courseId: number;
  topicIds?: number[];
  difficulty?: string;
  count: number;
  excludeIds?: number[];
  targetUsage: 'game' | 'cbt' | 'flashcard';
  allowAiSupplement?: boolean;
}): Promise<Array<GameQuestionItem & { options: string[]; correctOptionIndex: number }>> {
  const topicRows = await db.select().from(topics).where(eq(topics.courseId, params.courseId));
  const topicTitleMap = new Map(topicRows.map((t) => [t.id, t.title]));

  const conditions = [eq(questions.courseId, params.courseId)];
  if (params.topicIds && params.topicIds.length > 0) {
    conditions.push(inArray(questions.topicId, params.topicIds));
  }
  if (params.difficulty && params.difficulty !== 'all') {
    conditions.push(eq(questions.difficulty, params.difficulty));
  }
  if (params.excludeIds && params.excludeIds.length > 0) {
    conditions.push(notInArray(questions.id, params.excludeIds));
  }

  // 1. Prefer approved questions with lowest exposure count first
  const approvedRows = await db
    .select()
    .from(questions)
    .where(and(...conditions, eq(questions.approvalStatus, 'approved')))
    .orderBy(asc(questions.exposureCount))
    .limit(params.count * 2);

  let pool = shuffleArray(approvedRows).slice(0, params.count);

  // 2. Supplement with saved AI-generated pending questions if approved bank is short
  if (pool.length < params.count) {
    const pickedIds = new Set([...(params.excludeIds ?? []), ...pool.map((q) => q.id)]);
    const savedExtra = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.courseId, params.courseId),
          eq(questions.approvalStatus, 'pending_review'),
          ...(params.topicIds && params.topicIds.length > 0 ? [inArray(questions.topicId, params.topicIds)] : []),
          ...(pickedIds.size > 0 ? [notInArray(questions.id, Array.from(pickedIds))] : [])
        )
      )
      .orderBy(asc(questions.exposureCount))
      .limit(params.count - pool.length);

    pool = [...pool, ...savedExtra];
  }

  // 3. If still short and AI supplementation is allowed, generate a batch (gracefully resilient if AI offline)
  if (pool.length < params.count && params.allowAiSupplement) {
    const shortage = Math.min(Math.max(params.count - pool.length, 10), 15);
    try {
      const targetTopicId = params.topicIds && params.topicIds.length > 0 ? params.topicIds[0] : undefined;
      const gen = await generateAndStoreQuestionBatch({
        courseId: params.courseId,
        topicId: targetTopicId,
        count: shortage,
        targetUsage: params.targetUsage,
        autoApproveValidated: true,
      });
      pool = [...pool, ...gen.inserted.slice(0, params.count - pool.length)];
    } catch (err) {
      console.error('AI supplement unavailable, continuing with saved bank:', err);
    }
  }

  // 4. Never break an active game if excludeIds exhausted the bank — recycle approved bank cleanly if empty
  if (pool.length === 0 && params.excludeIds && params.excludeIds.length > 0) {
    const recycled = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.courseId, params.courseId),
          eq(questions.approvalStatus, 'approved'),
          ...(params.topicIds && params.topicIds.length > 0 ? [inArray(questions.topicId, params.topicIds)] : [])
        )
      )
      .orderBy(asc(questions.exposureCount))
      .limit(params.count);
    pool = shuffleArray(recycled);
  }

  // Increment exposure counts asynchronously
  const selectedIds = pool.map((q) => q.id);
  if (selectedIds.length > 0) {
    await db
      .update(questions)
      .set({ exposureCount: sql`${questions.exposureCount} + 1` })
      .where(inArray(questions.id, selectedIds));
  }

  return pool.map((q) => ({
    id: q.id,
    topicId: q.topicId,
    topicTitle: topicTitleMap.get(q.topicId) ?? 'CSC 103',
    subtopic: q.subtopic,
    lectureRef: q.lectureRef,
    difficulty: q.difficulty,
    questionText: q.questionText,
    answerText: q.answerText,
    explanation: q.explanation,
    options: Array.isArray(q.optionsJson) && q.optionsJson.length === 4 ? q.optionsJson : [q.answerText, 'None of the above', 'All of the above', 'Insufficient information'],
    correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
  }));
}

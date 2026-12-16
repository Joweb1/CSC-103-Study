import crypto from 'node:crypto';
import express, { type Router } from 'express';
import multer from 'multer';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  aiGenerationLogs,
  awards,
  cbtSessions,
  cbtSubmissions,
  courseDocuments,
  courses,
  flashcardCollections,
  gameParticipants,
  gameRooms,
  guestIdentities,
  knowledgeChunks,
  lectures,
  platformSettings,
  questions,
  topics,
  userFlashcardProgress,
  users,
} from '../db/schema.ts';
import {
  getUserLastActiveMs,
  optionalAuth,
  requireAuth,
  requireSuperAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import { computeMostUsedFeature, isUserActiveRecently } from '../lib/flashcardFormat.ts';
import {
  computeGameAwards,
  computeRankings,
  createInitialGameState,
  expireHostDisconnect,
  judgeAnswer,
  markParticipantConnection,
  needsBatchReplenishment,
  projectStateForParticipant,
  removeParticipantFromGame,
  type AuthoritativeGameState,
  type GameParticipantState,
} from '../engine/gameRules.ts';
import { gradeCbtSubmission, rankGroupCbtSubmissions } from '../engine/cbtRules.ts';
import { computeSimilarityHash } from '../engine/similarity.ts';
import { ensureSeeded } from './seed.ts';
import { ensureDatabaseReady, isDatabaseReady, pingDatabase } from './dbReady.ts';
import { generateAndStoreQuestionBatch, selectMixedQuestions } from './questionBankService.ts';
import {
  getAiProviderConfig,
  getProviderAvailability,
  testProviderConnection,
  type AiProviderId,
} from './aiService.ts';
import {
  deleteCourseDocumentOriginal,
  processCourseDocument,
  saveUploadedCourseDocument,
} from './documentService.ts';
import { realTimeHub } from './gameHub.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (file.mimetype === 'application/pdf' || lower.endsWith('.pdf') || lower.endsWith('.txt')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF or plain-text course materials are supported.'));
    }
  },
});

function hashValue(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

// Lightweight in-memory rate limiter for AI & mutating routes.
// Keys by authenticated user/guest token when available so students sharing a campus Wi-Fi
// or mobile carrier CGNAT IP never block each other.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    const guestToken = req.headers['x-guest-token'];
    let identityKey: string;
    let effectiveLimit = maxPerMinute;

    if (typeof authHeader === 'string' && authHeader.length > 16) {
      identityKey = `auth:${hashValue(authHeader).slice(0, 16)}`;
    } else if (typeof guestToken === 'string' && guestToken.trim().length > 0) {
      identityKey = `guest:${hashValue(guestToken).slice(0, 16)}`;
    } else {
      identityKey = `ip:${req.ip || 'unknown'}`;
      // Generous shared-IP allowance for campus Wi-Fi / mobile carrier CGNAT
      effectiveLimit = Math.max(maxPerMinute * 6, 60);
    }

    const key = `${req.path}:${identityKey}`;
    const now = Date.now();
    if (rateBuckets.size > 1000) {
      for (const [k, b] of rateBuckets) {
        if (now > b.resetAt) rateBuckets.delete(k);
      }
    }

    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= effectiveLimit) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

async function resolveOrCreateGuest(emailRaw: string, displayNameRaw: string, existingToken?: string) {
  const email = emailRaw.trim().toLowerCase();
  const displayName = displayNameRaw.trim();
  if (existingToken) {
    const existing = await db
      .select()
      .from(guestIdentities)
      .where(eq(guestIdentities.tokenHash, hashValue(existingToken)))
      .limit(1);
    if (existing[0] && existing[0].email === email) {
      if (existing[0].displayName !== displayName) {
        await db
          .update(guestIdentities)
          .set({ displayName })
          .where(eq(guestIdentities.id, existing[0].id));
      }
      return { guest: { ...existing[0], displayName }, guestToken: existingToken };
    }
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  const [inserted] = await db
    .insert(guestIdentities)
    .values({
      tokenHash: hashValue(rawToken),
      email,
      displayName,
    })
    .returning();

  return { guest: inserted, guestToken: rawToken };
}

function buildRoomMeta(room: typeof gameRooms.$inferSelect) {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    visibility: room.visibility,
    hostUserId: room.hostUserId,
    hostDisplayName: room.hostDisplayName,
    topicIds: room.topicIdsJson ?? [],
    questionMode: room.questionMode,
    targetQuestionCount: room.targetQuestionCount,
    maxParticipants: room.maxParticipants,
    status: room.status,
    hasPin: Boolean(room.accessPinHash),
    createdAt: room.createdAt,
  };
}

async function persistFinishedRoomStats(room: typeof gameRooms.$inferSelect, state: AuthoritativeGameState) {
  for (const p of state.participants) {
    await db
      .update(gameParticipants)
      .set({
        score: p.score,
        correctAnswers: p.correctAnswers,
        wrongAttempts: p.wrongAttempts,
        questionerPoints: p.questionerPoints,
        isRemoved: p.isRemoved,
      })
      .where(and(eq(gameParticipants.roomId, room.id), eq(gameParticipants.participantKey, p.key)));
  }

  const computed = computeGameAwards(state);
  const participantMap = new Map(state.participants.map((p) => [p.key, p]));

  for (const award of computed) {
    const p = participantMap.get(award.participantKey);
    if (!p) continue;
    await db.insert(awards).values({
      userId: p.userId,
      guestIdentityId: p.guestIdentityId,
      awardCode: award.awardCode,
      title: award.title,
      description: award.description,
      tier: award.tier,
      sourceType: 'game',
      sourceId: room.code,
    });
  }

  // Knowledge Seeker milestone for registered players with >= 2 completed games
  for (const p of state.participants) {
    if (!p.userId) continue;
    const [{ total }] = await db
      .select({ total: count() })
      .from(gameParticipants)
      .where(eq(gameParticipants.userId, p.userId));
    if (total >= 2) {
      const existing = await db
        .select()
        .from(awards)
        .where(and(eq(awards.userId, p.userId), eq(awards.awardCode, 'knowledge_seeker')))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(awards).values({
          userId: p.userId,
          guestIdentityId: null,
          awardCode: 'knowledge_seeker',
          title: 'Knowledge Seeker',
          description: 'Participated in multiple CSC 103 multiplayer flashcard games.',
          tier: 'special',
          sourceType: 'milestone',
          sourceId: room.code,
        });
      }
    }
  }
}

export function createApiRouter(): Router {
  const router = express.Router();
  realTimeHub.registerFinishHandler(persistFinishedRoomStats);

  // Public diagnostic health check (verifies backend + PostgreSQL connectivity without leaking secrets)
  router.get('/health', async (_req, res) => {
    const dbPing = await pingDatabase();
    res.status(dbPing.ok ? 200 : 503).json({
      ok: dbPing.ok,
      dbConnected: dbPing.ok,
      dbReady: isDatabaseReady(),
      dbLatencyMs: dbPing.latencyMs,
      uptimeSeconds: Math.round(process.uptime()),
      ...(dbPing.ok ? {} : { error: 'Database connection is waking up or unavailable.' }),
    });
  });

  // Ensure schema & curriculum are ready (serialized with server startup, retries transient DB wakeups)
  router.use(async (_req, res, next) => {
    try {
      await ensureDatabaseReady();
      next();
    } catch (error) {
      console.error('Database initialization error:', error);
      res.setHeader('Retry-After', '3');
      res.status(503).json({ error: 'Database is waking up or temporarily unavailable. Retrying shortly.' });
    }
  });

  // ===========================================================================
  // AUTH, PROFILE & LEADERBOARD
  // ===========================================================================

  router.get('/me', optionalAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.dbUser) {
        res.json({ authenticated: false, user: null, isSuperAdmin: false });
        return;
      }

      const unclaimedGuests = await db
        .select({ id: guestIdentities.id })
        .from(guestIdentities)
        .where(
          and(
            eq(guestIdentities.email, req.dbUser.email.toLowerCase()),
            sql`${guestIdentities.claimedByUserId} IS NULL`
          )
        );

      res.json({
        authenticated: true,
        user: req.dbUser,
        isSuperAdmin: Boolean(req.isSuperAdmin),
        emailVerified: Boolean(req.firebaseUser?.email_verified),
        claimableGuestSessionsCount: unclaimedGuests.length,
      });
    } catch (error) {
      console.error('GET /api/me failed:', error);
      res.status(500).json({ error: 'Failed to load account status.' });
    }
  });

  router.post('/profile/claim-guest', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.dbUser || !req.firebaseUser) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      if (!req.firebaseUser.email_verified) {
        res.status(403).json({
          error: 'Verified Google email ownership is required before claiming guest progress.',
        });
        return;
      }

      const verifiedEmail = req.dbUser.email.trim().toLowerCase();
      const unclaimed = await db
        .select()
        .from(guestIdentities)
        .where(
          and(
            eq(guestIdentities.email, verifiedEmail),
            sql`${guestIdentities.claimedByUserId} IS NULL`
          )
        );

      if (unclaimed.length === 0) {
        res.json({ claimedCount: 0, message: 'No unclaimed guest records found for your verified email.' });
        return;
      }

      const guestIds = unclaimed.map((g) => g.id);

      await db.transaction(async (tx) => {
        await tx
          .update(guestIdentities)
          .set({ claimedByUserId: req.dbUser!.id })
          .where(inArray(guestIdentities.id, guestIds));

        await tx
          .update(gameParticipants)
          .set({ userId: req.dbUser!.id })
          .where(inArray(gameParticipants.guestIdentityId, guestIds));

        await tx
          .update(cbtSubmissions)
          .set({ userId: req.dbUser!.id })
          .where(inArray(cbtSubmissions.guestIdentityId, guestIds));

        await tx
          .update(awards)
          .set({ userId: req.dbUser!.id })
          .where(inArray(awards.guestIdentityId, guestIds));
      });

      res.json({
        claimedCount: guestIds.length,
        message: `Successfully transferred ${guestIds.length} guest session record(s) and earned awards to your account.`,
      });
    } catch (error) {
      console.error('Claim guest progress error:', error);
      res.status(500).json({ error: 'Could not transfer guest records right now.' });
    }
  });

  router.get('/profile/summary', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const guestToken = typeof req.headers['x-guest-token'] === 'string' ? req.headers['x-guest-token'] : null;

      if (req.dbUser) {
        const uid = req.dbUser.id;
        const userGames = await db
          .select({
            roomId: gameParticipants.roomId,
            score: gameParticipants.score,
            correctAnswers: gameParticipants.correctAnswers,
            wrongAttempts: gameParticipants.wrongAttempts,
            joinedAt: gameParticipants.joinedAt,
            roomName: gameRooms.name,
            roomCode: gameRooms.code,
            roomStatus: gameRooms.status,
          })
          .from(gameParticipants)
          .innerJoin(gameRooms, eq(gameParticipants.roomId, gameRooms.id))
          .where(eq(gameParticipants.userId, uid))
          .orderBy(desc(gameParticipants.joinedAt))
          .limit(20);

        const userCbt = await db
          .select({
            id: cbtSubmissions.id,
            score: cbtSubmissions.score,
            totalQuestions: cbtSubmissions.totalQuestions,
            percentage: cbtSubmissions.percentage,
            submittedAt: cbtSubmissions.submittedAt,
            title: cbtSessions.title,
            mode: cbtSessions.mode,
          })
          .from(cbtSubmissions)
          .innerJoin(cbtSessions, eq(cbtSubmissions.sessionId, cbtSessions.id))
          .where(and(eq(cbtSubmissions.userId, uid), eq(cbtSubmissions.isSubmitted, true)))
          .orderBy(desc(cbtSubmissions.submittedAt))
          .limit(20);

        const userAwards = await db
          .select()
          .from(awards)
          .where(eq(awards.userId, uid))
          .orderBy(desc(awards.earnedAt));

        const savedCards = await db
          .select({
            questionId: userFlashcardProgress.questionId,
            status: userFlashcardProgress.status,
            saved: userFlashcardProgress.saved,
            questionText: questions.questionText,
            answerText: questions.answerText,
            topicId: questions.topicId,
          })
          .from(userFlashcardProgress)
          .innerJoin(questions, eq(userFlashcardProgress.questionId, questions.id))
          .where(and(eq(userFlashcardProgress.userId, uid), eq(userFlashcardProgress.saved, true)))
          .limit(40);

        const gamesWon = userAwards.filter((a) => a.awardCode === 'champion').length;
        const avgCbt =
          userCbt.length > 0
            ? Math.round(userCbt.reduce((acc, c) => acc + c.percentage, 0) / userCbt.length)
            : 0;

        res.json({
          mode: 'account',
          profile: {
            displayName: req.dbUser.displayName,
            avatarUrl: req.dbUser.avatarUrl,
            role: req.dbUser.role,
          },
          stats: {
            gamesPlayed: userGames.length,
            gamesWon,
            cbtCompleted: userCbt.length,
            avgCbtScore: avgCbt,
            awardsCount: userAwards.length,
            savedFlashcardsCount: savedCards.length,
          },
          recentGames: userGames,
          recentCbt: userCbt,
          awards: userAwards,
          savedFlashcards: savedCards,
        });
        return;
      }

      if (guestToken) {
        const [guest] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(guestToken)))
          .limit(1);

        if (guest) {
          const gAwards = await db
            .select()
            .from(awards)
            .where(eq(awards.guestIdentityId, guest.id))
            .orderBy(desc(awards.earnedAt));

          const gGames = await db
            .select({
              roomId: gameParticipants.roomId,
              score: gameParticipants.score,
              correctAnswers: gameParticipants.correctAnswers,
              wrongAttempts: gameParticipants.wrongAttempts,
              joinedAt: gameParticipants.joinedAt,
              roomName: gameRooms.name,
              roomCode: gameRooms.code,
              roomStatus: gameRooms.status,
            })
            .from(gameParticipants)
            .innerJoin(gameRooms, eq(gameParticipants.roomId, gameRooms.id))
            .where(eq(gameParticipants.guestIdentityId, guest.id))
            .orderBy(desc(gameParticipants.joinedAt))
            .limit(20);

          const gCbt = await db
            .select({
              id: cbtSubmissions.id,
              score: cbtSubmissions.score,
              totalQuestions: cbtSubmissions.totalQuestions,
              percentage: cbtSubmissions.percentage,
              submittedAt: cbtSubmissions.submittedAt,
              title: cbtSessions.title,
              mode: cbtSessions.mode,
            })
            .from(cbtSubmissions)
            .innerJoin(cbtSessions, eq(cbtSubmissions.sessionId, cbtSessions.id))
            .where(and(eq(cbtSubmissions.guestIdentityId, guest.id), eq(cbtSubmissions.isSubmitted, true)))
            .orderBy(desc(cbtSubmissions.submittedAt))
            .limit(20);

          const avgCbt =
            gCbt.length > 0 ? Math.round(gCbt.reduce((acc, c) => acc + c.percentage, 0) / gCbt.length) : 0;

          res.json({
            mode: 'guest',
            profile: { displayName: guest.displayName, avatarUrl: null, role: 'guest' },
            stats: {
              gamesPlayed: gGames.length,
              gamesWon: gAwards.filter((a) => a.awardCode === 'champion').length,
              cbtCompleted: gCbt.length,
              avgCbtScore: avgCbt,
              awardsCount: gAwards.length,
              savedFlashcardsCount: 0,
            },
            recentGames: gGames,
            recentCbt: gCbt,
            awards: gAwards,
            savedFlashcards: [],
          });
          return;
        }
      }

      res.json({
        mode: 'anonymous',
        profile: null,
        stats: {
          gamesPlayed: 0,
          gamesWon: 0,
          cbtCompleted: 0,
          avgCbtScore: 0,
          awardsCount: 0,
          savedFlashcardsCount: 0,
        },
        recentGames: [],
        recentCbt: [],
        awards: [],
        savedFlashcards: [],
      });
    } catch (error) {
      console.error('GET /api/profile/summary failed:', error);
      res.status(500).json({ error: 'Failed to load profile summary.' });
    }
  });

  router.get('/leaderboard', async (_req, res) => {
    try {
      // Privacy-conscious leaderboard: display names & aggregated scores only, NEVER emails
      const rows = await db
        .select({
          displayName: gameParticipants.displayName,
          totalScore: sql<number>`CAST(SUM(${gameParticipants.score}) AS INTEGER)`,
          totalCorrect: sql<number>`CAST(SUM(${gameParticipants.correctAnswers}) AS INTEGER)`,
          gamesCount: sql<number>`CAST(COUNT(${gameParticipants.id}) AS INTEGER)`,
        })
        .from(gameParticipants)
        .groupBy(gameParticipants.displayName)
        .orderBy(desc(sql`SUM(${gameParticipants.score})`))
        .limit(20);

      res.json({ leaderboard: rows });
    } catch (error) {
      console.error('GET /api/leaderboard failed:', error);
      res.status(500).json({ error: 'Failed to load leaderboard.' });
    }
  });

  // ===========================================================================
  // COURSES, TOPICS & FLASHCARDS
  // ===========================================================================

  router.get('/courses', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const courseList = await db.select().from(courses).where(eq(courses.isActive, true));
      const primary = courseList[0];
      if (!primary) {
        res.json({ courses: [], topics: [] });
        return;
      }

      const topicList = await db.select().from(topics).where(eq(topics.courseId, primary.id));
      const qCounts = await db
        .select({
          topicId: questions.topicId,
          total: count(),
        })
        .from(questions)
        .where(and(eq(questions.courseId, primary.id), eq(questions.approvalStatus, 'approved')))
        .groupBy(questions.topicId);

      const countMap = new Map(qCounts.map((q) => [q.topicId, Number(q.total)]));

      let progressMap = new Map<number, { known: number; saved: number }>();
      if (req.dbUser) {
        const progRows = await db
          .select({
            topicId: questions.topicId,
            status: userFlashcardProgress.status,
            saved: userFlashcardProgress.saved,
          })
          .from(userFlashcardProgress)
          .innerJoin(questions, eq(userFlashcardProgress.questionId, questions.id))
          .where(eq(userFlashcardProgress.userId, req.dbUser.id));

        for (const r of progRows) {
          const entry = progressMap.get(r.topicId) ?? { known: 0, saved: 0 };
          if (r.status === 'known') entry.known += 1;
          if (r.saved) entry.saved += 1;
          progressMap.set(r.topicId, entry);
        }
      }

      const enrichedTopics = topicList.map((t) => {
        const cardCount = countMap.get(t.id) ?? 0;
        const prog = progressMap.get(t.id) ?? { known: 0, saved: 0 };
        return {
          ...t,
          cardCount,
          knownCount: prog.known,
          savedCount: prog.saved,
          completionPct: cardCount > 0 ? Math.min(100, Math.round((prog.known / cardCount) * 100)) : 0,
        };
      });

      res.json({
        courses: courseList,
        activeCourse: primary,
        topics: enrichedTopics,
      });
    } catch (error) {
      console.error('GET /api/courses failed:', error);
      res.status(500).json({ error: 'Failed to load courses and decks.' });
    }
  });

  router.get('/flashcards/deck/:topicId', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const topicId = Number(req.params['topicId']);
      if (!Number.isInteger(topicId) || topicId <= 0) {
        res.status(400).json({ error: 'Invalid topic ID.' });
        return;
      }

      const [topic] = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
      if (!topic) {
        res.status(404).json({ error: 'Deck not found.' });
        return;
      }

      const cards = await db
        .select()
        .from(questions)
        .where(and(eq(questions.topicId, topicId), eq(questions.approvalStatus, 'approved')))
        .orderBy(desc(questions.createdAt));

      const userProg = new Map<number, { status: string; saved: boolean }>();
      if (req.dbUser) {
        const rows = await db
          .select()
          .from(userFlashcardProgress)
          .where(eq(userFlashcardProgress.userId, req.dbUser.id));
        for (const r of rows) {
          userProg.set(r.questionId, { status: r.status, saved: r.saved });
        }
      }

      res.json({
        topic,
        cards: cards.map((c) => ({
          id: c.id,
          topicId: c.topicId,
          topicTitle: topic.title,
          subtopic: c.subtopic,
          lectureRef: c.lectureRef,
          sourceDocument: c.sourceDocument,
          sourcePage: c.sourcePage,
          difficulty: c.difficulty,
          questionText: c.questionText,
          answerText: c.answerText,
          explanation: c.explanation,
          options: c.optionsJson ?? [],
          correctOptionIndex: c.correctOptionIndex ?? 0,
          userStatus: userProg.get(c.id)?.status ?? null,
          saved: userProg.get(c.id)?.saved ?? false,
        })),
      });
    } catch (error) {
      console.error('GET /api/flashcards/deck failed:', error);
      res.status(500).json({ error: 'Failed to load flashcard deck.' });
    }
  });

  router.get('/flashcards/offline-bundle', async (req, res) => {
    try {
      const topicIdParam = req.query['topicId'] ? Number(req.query['topicId']) : null;
      const courseId = await ensureSeeded();
      const topicRows = await db.select().from(topics).where(eq(topics.courseId, courseId));
      const topicMap = new Map(topicRows.map((t) => [t.id, t]));

      const whereClause = topicIdParam
        ? and(
            eq(questions.courseId, courseId),
            eq(questions.topicId, topicIdParam),
            eq(questions.approvalStatus, 'approved')
          )
        : and(eq(questions.courseId, courseId), eq(questions.approvalStatus, 'approved'));

      const qRows = await db.select().from(questions).where(whereClause).limit(150);

      res.json({
        downloadedAt: Date.now(),
        topics: topicIdParam ? topicRows.filter((t) => t.id === topicIdParam) : topicRows,
        cards: qRows.map((c) => ({
          id: c.id,
          topicId: c.topicId,
          topicTitle: topicMap.get(c.topicId)?.title ?? 'CSC 103',
          subtopic: c.subtopic,
          lectureRef: c.lectureRef,
          sourceDocument: c.sourceDocument,
          sourcePage: c.sourcePage,
          difficulty: c.difficulty,
          questionText: c.questionText,
          answerText: c.answerText,
          explanation: c.explanation,
          options: c.optionsJson ?? [],
          correctOptionIndex: c.correctOptionIndex ?? 0,
        })),
      });
    } catch (error) {
      console.error('GET /api/flashcards/offline-bundle failed:', error);
      res.status(500).json({ error: 'Failed to prepare offline bundle.' });
    }
  });

  router.post('/flashcards/progress', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        questionId: z.number().int().positive(),
        status: z.enum(['known', 'needs_revision']).optional(),
        saved: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid flashcard progress payload.' });
        return;
      }

      const { questionId, status, saved } = parsed.data;
      const existing = await db
        .select()
        .from(userFlashcardProgress)
        .where(
          and(
            eq(userFlashcardProgress.userId, req.dbUser!.id),
            eq(userFlashcardProgress.questionId, questionId)
          )
        )
        .limit(1);

      const nextStatus = status ?? existing[0]?.status ?? 'needs_revision';
      const nextSaved = saved ?? existing[0]?.saved ?? false;

      const [row] = await db
        .insert(userFlashcardProgress)
        .values({
          userId: req.dbUser!.id,
          questionId,
          status: nextStatus,
          saved: nextSaved,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userFlashcardProgress.userId, userFlashcardProgress.questionId],
          set: { status: nextStatus, saved: nextSaved, updatedAt: new Date() },
        })
        .returning();

      res.json({ progress: row });
    } catch (error) {
      console.error('POST /api/flashcards/progress failed:', error);
      res.status(500).json({ error: 'Failed to save flashcard progress.' });
    }
  });

  router.get('/flashcards/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(flashcardCollections)
        .where(eq(flashcardCollections.userId, req.dbUser!.id))
        .orderBy(desc(flashcardCollections.updatedAt));
      res.json({ collections: rows });
    } catch (error) {
      console.error('GET collections failed:', error);
      res.status(500).json({ error: 'Failed to load personal collections.' });
    }
  });

  router.post('/flashcards/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(80),
        description: z.string().max(240).optional(),
        cardIds: z.array(z.number().int().positive()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Collection name must be between 2 and 80 characters.' });
        return;
      }
      const [created] = await db
        .insert(flashcardCollections)
        .values({
          userId: req.dbUser!.id,
          name: parsed.data.name.trim(),
          description: parsed.data.description?.trim() ?? '',
          cardIdsJson: parsed.data.cardIds ?? [],
        })
        .returning();
      res.status(201).json({ collection: created });
    } catch (error) {
      console.error('POST collection failed:', error);
      res.status(500).json({ error: 'Failed to create collection.' });
    }
  });

  router.put('/flashcards/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        name: z.string().min(2).max(80).optional(),
        description: z.string().max(240).optional(),
        cardIds: z.array(z.number().int().positive()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || !Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid collection update.' });
        return;
      }

      const [updated] = await db
        .update(flashcardCollections)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description.trim() } : {}),
          ...(parsed.data.cardIds ? { cardIdsJson: parsed.data.cardIds } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(flashcardCollections.id, id), eq(flashcardCollections.userId, req.dbUser!.id)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      res.json({ collection: updated });
    } catch (error) {
      console.error('PUT collection failed:', error);
      res.status(500).json({ error: 'Failed to update collection.' });
    }
  });

  router.delete('/flashcards/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      await db
        .delete(flashcardCollections)
        .where(and(eq(flashcardCollections.id, id), eq(flashcardCollections.userId, req.dbUser!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE collection failed:', error);
      res.status(500).json({ error: 'Failed to delete collection.' });
    }
  });

  router.post('/flashcards/generate', rateLimit(10), optionalAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        topicId: z.number().int().positive().optional(),
        topicIds: z.array(z.number().int().positive()).optional(),
        allTopics: z.boolean().optional(),
        count: z.union([z.literal(5), z.literal(10), z.literal(20)]).default(5),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Choose 5, 10, or 20 flashcards and at least one subject.' });
        return;
      }
      const hasSelection =
        Boolean(parsed.data.allTopics) ||
        Boolean(parsed.data.topicId) ||
        (parsed.data.topicIds !== undefined && parsed.data.topicIds.length > 0);
      if (!hasSelection) {
        res.status(400).json({ error: 'Please select at least one CSC 103 subject or Select All Subjects.' });
        return;
      }
      const courseId = await ensureSeeded();
      const result = await generateAndStoreQuestionBatch({
        courseId,
        topicId: parsed.data.topicId,
        topicIds: parsed.data.topicIds,
        allTopics: parsed.data.allTopics,
        count: parsed.data.count,
        targetUsage: 'flashcard',
        autoApproveValidated: true,
      });

      res.json({
        generatedCount: result.inserted.length,
        provider: result.provider,
        model: result.model,
        cards: result.inserted,
      });
    } catch (error) {
      console.error('POST /api/flashcards/generate failed:', error);
      res.status(503).json({
        error:
          error instanceof Error
            ? error.message
            : 'AI flashcard generation is temporarily unavailable. You can still study all saved decks.',
      });
    }
  });

  // ===========================================================================
  // MULTIPLAYER FLASHCARD GAME (PRIMARY FEATURE — SERVER-AUTHORITATIVE)
  // ===========================================================================

  router.get('/rooms', async (_req, res) => {
    try {
      const rooms = await db
        .select()
        .from(gameRooms)
        .where(and(eq(gameRooms.visibility, 'public'), inArray(gameRooms.status, ['lobby', 'active', 'paused'])))
        .orderBy(desc(gameRooms.createdAt))
        .limit(24);

      const roomIds = rooms.map((r) => r.id);
      const counts =
        roomIds.length > 0
          ? await db
              .select({ roomId: gameParticipants.roomId, total: count() })
              .from(gameParticipants)
              .where(and(inArray(gameParticipants.roomId, roomIds), eq(gameParticipants.isRemoved, false)))
              .groupBy(gameParticipants.roomId)
          : [];
      const countMap = new Map(counts.map((c) => [c.roomId, Number(c.total)]));

      res.json({
        rooms: rooms.map((r) => ({
          ...buildRoomMeta(r),
          participantCount: countMap.get(r.id) ?? 0,
        })),
      });
    } catch (error) {
      console.error('GET /api/rooms failed:', error);
      res.status(500).json({ error: 'Failed to load public games.' });
    }
  });

  router.post('/rooms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(64),
        visibility: z.enum(['public', 'private']).default('public'),
        topicIds: z.array(z.number().int().positive()).default([]),
        questionMode: z.enum(['fixed', 'generate_as_we_go']).default('generate_as_we_go'),
        targetQuestionCount: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50)]).nullable().optional(),
        maxParticipants: z.number().int().min(2).max(30).default(12),
        accessPin: z.string().max(12).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please provide a valid game name and settings.' });
        return;
      }

      const courseId = await ensureSeeded();
      const code = generateRoomCode();
      const host = req.dbUser!;
      const hostKey = `u_${host.id}`;

      const hostParticipant: GameParticipantState = {
        key: hostKey,
        userId: host.id,
        guestIdentityId: null,
        displayName: host.displayName,
        seatOrder: 0,
        score: 0,
        correctAnswers: 0,
        wrongAttempts: 0,
        questionerPoints: 0,
        earlyMisses: 0,
        topicCorrect: {},
        isReady: true,
        isConnected: true,
        isRemoved: false,
      };

      const initialState: AuthoritativeGameState = {
        status: 'lobby',
        questionMode: parsed.data.questionMode,
        targetQuestionCount:
          parsed.data.questionMode === 'fixed' ? parsed.data.targetQuestionCount ?? 20 : null,
        participants: [hostParticipant],
        questionQueue: [],
        usedQuestionIds: [],
        currentQuestionIndex: 0,
        currentQuestionNumber: 0,
        currentQuestionerKey: null,
        currentResponderKey: null,
        attemptedKeysForCurrentQuestion: [],
        turnVersion: 0,
        lastRoundSummary: null,
        startedAtMs: null,
        finishedAtMs: null,
        totalQuestionsCompleted: 0,
        batchGenerationInFlight: false,
        hostKey,
        pausedByHostDisconnect: false,
        hostDisconnectedAtMs: null,
        hostDisconnectDeadlineMs: null,
        endedReason: null,
        lastPresenceEvent: null,
      };

      const [room] = await db
        .insert(gameRooms)
        .values({
          code,
          courseId,
          hostUserId: host.id,
          hostDisplayName: host.displayName,
          name: parsed.data.name.trim(),
          visibility: parsed.data.visibility,
          topicIdsJson: parsed.data.topicIds,
          questionMode: parsed.data.questionMode,
          targetQuestionCount: initialState.targetQuestionCount,
          maxParticipants: parsed.data.maxParticipants,
          accessPinHash: parsed.data.accessPin?.trim() ? hashValue(parsed.data.accessPin.trim()) : null,
          status: 'lobby',
          stateJson: initialState as unknown as Record<string, unknown>,
        })
        .returning();

      await db.insert(gameParticipants).values({
        roomId: room.id,
        userId: host.id,
        guestIdentityId: null,
        participantKey: hostKey,
        displayName: host.displayName,
        email: host.email.toLowerCase(),
        seatOrder: 0,
      });

      res.status(201).json({
        room: buildRoomMeta(room),
        participantKey: hostKey,
        game: projectStateForParticipant(initialState, hostKey),
      });
    } catch (error) {
      console.error('POST /api/rooms failed:', error);
      res.status(500).json({ error: 'Could not create game.' });
    }
  });

  router.post('/rooms/:code/join', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const schema = z.object({
        displayName: z.string().min(2).max(40).optional(),
        email: z.string().email().optional(),
        accessPin: z.string().max(12).optional(),
        guestToken: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please enter a valid display name and email address.' });
        return;
      }

      const result = await realTimeHub.withRoomLock(code, async () => {
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
        if (!room) {
          return { status: 404, body: { error: 'Game not found. Check the game code and try again.' } };
        }
        if (room.status === 'finished') {
          return { status: 400, body: { error: 'This game has already finished.' } };
        }
        if (room.accessPinHash) {
          const pin = parsed.data.accessPin?.trim() ?? '';
          if (!pin || hashValue(pin) !== room.accessPinHash) {
            return { status: 403, body: { error: 'Invalid game access PIN.' } };
          }
        }

        const state = room.stateJson as unknown as AuthoritativeGameState;
        const expiredCheck = expireHostDisconnect(state, Date.now());
        if (expiredCheck.expired) {
          const [endedRoom] = await db
            .update(gameRooms)
            .set({
              status: 'finished',
              finishedAt: new Date(),
              stateJson: expiredCheck.nextState as unknown as Record<string, unknown>,
              updatedAt: new Date(),
            })
            .where(eq(gameRooms.id, room.id))
            .returning();
          await persistFinishedRoomStats(endedRoom, expiredCheck.nextState);
          realTimeHub.clearHostExpiryTimer(code);
          realTimeHub.broadcastRoomState(code, buildRoomMeta(endedRoom), expiredCheck.nextState);
          return { status: 400, body: { error: 'This game ended because the host did not return in time.' } };
        }

        const email = req.dbUser ? req.dbUser.email.toLowerCase() : parsed.data.email?.trim().toLowerCase();
        const displayName = req.dbUser ? req.dbUser.displayName : parsed.data.displayName?.trim();

        if (!email || !displayName) {
          return { status: 400, body: { error: 'Display name and email address are required to join.' } };
        }

        const existingParticipant = await db
          .select()
          .from(gameParticipants)
          .where(and(eq(gameParticipants.roomId, room.id), eq(gameParticipants.email, email)))
          .limit(1);

        if (existingParticipant[0]) {
          const p = existingParticipant[0];
          // Check if caller is reconnecting with their own verified account or matching guest token
          const isSameAccount = Boolean(req.dbUser && p.userId === req.dbUser.id);
          let isSameGuest = false;
          if (!req.dbUser && parsed.data.guestToken && p.guestIdentityId) {
            const [g] = await db
              .select()
              .from(guestIdentities)
              .where(eq(guestIdentities.id, p.guestIdentityId))
              .limit(1);
            if (g && g.tokenHash === hashValue(parsed.data.guestToken)) {
              isSameGuest = true;
            }
          }

          if (isSameAccount || isSameGuest) {
            if (p.isRemoved) {
              return { status: 403, body: { error: 'You were removed from this game by the host.' } };
            }
            const isHostRejoining = Boolean(room.hostUserId && p.participantKey === `u_${room.hostUserId}`);
            realTimeHub.cancelDisconnectGrace(code, p.participantKey);
            const connRes = markParticipantConnection(state, p.participantKey, true, isHostRejoining);
            let latestRoom = room;
            let latestState = state;
            if (connRes.changed) {
              if (isHostRejoining) {
                realTimeHub.clearHostExpiryTimer(code);
              }
              const [updatedRoom] = await db
                .update(gameRooms)
                .set({
                  status: connRes.nextState.status,
                  stateJson: connRes.nextState as unknown as Record<string, unknown>,
                  updatedAt: new Date(),
                })
                .where(eq(gameRooms.id, room.id))
                .returning();
              latestRoom = updatedRoom;
              latestState = connRes.nextState;
              realTimeHub.broadcastRoomState(code, buildRoomMeta(updatedRoom), latestState);
            }
            return {
              status: 200,
              body: {
                room: buildRoomMeta(latestRoom),
                participantKey: p.participantKey,
                guestToken: parsed.data.guestToken ?? null,
                game: projectStateForParticipant(latestState, p.participantKey),
              },
            };
          }

          // Strict duplicate-email rejection per game requirement
          return {
            status: 409,
            body: {
              error:
                'This email address is already registered in this game. Please use your existing session on the device you joined with, or join with a different email.',
            },
          };
        }

        const activeCount = state.participants.filter((p) => !p.isRemoved).length;
        if (activeCount >= room.maxParticipants) {
          return { status: 400, body: { error: 'This game has reached its maximum number of participants.' } };
        }

        let guestId: number | null = null;
        let guestTokenOut: string | null = null;
        let participantKey = '';

        if (req.dbUser) {
          participantKey = `u_${req.dbUser.id}`;
        } else {
          const resolved = await resolveOrCreateGuest(email, displayName, parsed.data.guestToken);
          guestId = resolved.guest.id;
          guestTokenOut = resolved.guestToken;
          participantKey = `g_${guestId}`;
        }

        const seatOrder = state.participants.length;
        const newP: GameParticipantState = {
          key: participantKey,
          userId: req.dbUser?.id ?? null,
          guestIdentityId: guestId,
          displayName,
          seatOrder,
          score: 0,
          correctAnswers: 0,
          wrongAttempts: 0,
          questionerPoints: 0,
          earlyMisses: 0,
          topicCorrect: {},
          isReady: true,
          isConnected: true,
          isRemoved: false,
        };

        await db.insert(gameParticipants).values({
          roomId: room.id,
          userId: req.dbUser?.id ?? null,
          guestIdentityId: guestId,
          participantKey,
          displayName,
          email,
          seatOrder,
        });

        const nextState: AuthoritativeGameState = {
          ...state,
          participants: [...state.participants, newP],
        };

        await db
          .update(gameRooms)
          .set({ stateJson: nextState as unknown as Record<string, unknown>, updatedAt: new Date() })
          .where(eq(gameRooms.id, room.id));

        const roomMeta = buildRoomMeta(room);
        realTimeHub.broadcastRoomState(code, roomMeta, nextState);

        return {
          status: 200,
          body: {
            room: roomMeta,
            participantKey,
            guestToken: guestTokenOut,
            game: projectStateForParticipant(nextState, participantKey),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('POST /api/rooms/:code/join failed:', error);
      res.status(500).json({ error: 'Could not join game.' });
    }
  });

  router.get('/rooms/active', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const guestTokenHeader =
        typeof req.headers['x-guest-token'] === 'string' ? req.headers['x-guest-token'].trim() : null;

      let candidateRows: Array<{
        room: typeof gameRooms.$inferSelect;
        participant: typeof gameParticipants.$inferSelect;
      }> = [];

      if (req.dbUser) {
        candidateRows = await db
          .select({ room: gameRooms, participant: gameParticipants })
          .from(gameParticipants)
          .innerJoin(gameRooms, eq(gameParticipants.roomId, gameRooms.id))
          .where(
            and(
              eq(gameParticipants.userId, req.dbUser.id),
              eq(gameParticipants.isRemoved, false),
              inArray(gameRooms.status, ['lobby', 'active', 'paused'])
            )
          )
          .orderBy(desc(gameRooms.updatedAt))
          .limit(5);
      } else if (guestTokenHeader) {
        const [guest] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(guestTokenHeader)))
          .limit(1);
        if (guest) {
          candidateRows = await db
            .select({ room: gameRooms, participant: gameParticipants })
            .from(gameParticipants)
            .innerJoin(gameRooms, eq(gameParticipants.roomId, gameRooms.id))
            .where(
              and(
                eq(gameParticipants.guestIdentityId, guest.id),
                eq(gameParticipants.isRemoved, false),
                inArray(gameRooms.status, ['lobby', 'active', 'paused'])
              )
            )
            .orderBy(desc(gameRooms.updatedAt))
            .limit(5);
        }
      }

      for (const row of candidateRows) {
        const rawState = row.room.stateJson as unknown as AuthoritativeGameState;
        if (rawState.hostDisconnectDeadlineMs && Date.now() >= rawState.hostDisconnectDeadlineMs) {
          await realTimeHub.expireRoomIfTimedOut(row.room.code);
          continue;
        }
        const activeParticipants = rawState.participants.filter((p) => !p.isRemoved);
        const meInState = activeParticipants.find((p) => p.key === row.participant.participantKey);
        if (!meInState) continue;

        res.json({
          activeMatch: {
            code: row.room.code,
            name: row.room.name,
            status: row.room.status,
            participantKey: row.participant.participantKey,
            guestToken: guestTokenHeader,
            isHost: Boolean(req.dbUser && row.room.hostUserId === req.dbUser.id),
            hostDisplayName: row.room.hostDisplayName,
            participantCount: activeParticipants.length,
            currentQuestionNumber: rawState.currentQuestionNumber,
            pausedByHostDisconnect: Boolean(rawState.pausedByHostDisconnect),
            hostDisconnectDeadlineMs: rawState.hostDisconnectDeadlineMs ?? null,
          },
        });
        return;
      }

      res.json({ activeMatch: null });
    } catch (error) {
      console.error('GET /api/rooms/active failed:', error);
      res.status(500).json({ error: 'Failed to check active game.' });
    }
  });

  router.post('/rooms/:code/leave', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const guestToken =
        typeof req.body?.guestToken === 'string'
          ? req.body.guestToken
          : typeof req.headers['x-guest-token'] === 'string'
            ? req.headers['x-guest-token']
            : null;

      let actorKey: string | null = null;
      if (req.dbUser) {
        actorKey = `u_${req.dbUser.id}`;
      } else if (guestToken) {
        const [guest] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(guestToken)))
          .limit(1);
        if (guest) {
          actorKey = `g_${guest.id}`;
        }
      }

      if (!actorKey) {
        res.status(401).json({ error: 'Verified participant identity required to leave game.' });
        return;
      }

      const result = await realTimeHub.withRoomLock(code, async () => {
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
        if (!room) return { status: 404, body: { error: 'Game not found.' } };
        if (room.status === 'finished') {
          return { status: 200, body: { ok: true, status: 'finished' } };
        }

        realTimeHub.cancelDisconnectGrace(code, actorKey!);
        const state = room.stateJson as unknown as AuthoritativeGameState;
        const isHostActor = Boolean(room.hostUserId && actorKey === `u_${room.hostUserId}`);

        let nextState: AuthoritativeGameState;
        if (isHostActor) {
          // Explicit host exit ends the game cleanly so players aren't stranded
          realTimeHub.clearHostExpiryTimer(code);
          nextState = {
            ...state,
            status: 'finished',
            finishedAtMs: Date.now(),
            currentResponderKey: null,
            pausedByHostDisconnect: false,
            hostDisconnectDeadlineMs: null,
            endedReason: 'host_ended',
            lastPresenceEvent: {
              id: `${Date.now()}_${actorKey}_explicit_leave`,
              kind: 'explicit_leave',
              participantKey: actorKey!,
              displayName: room.hostDisplayName,
              timestamp: Date.now(),
            },
            turnVersion: state.turnVersion + 1,
          };
        } else {
          nextState = removeParticipantFromGame(state, actorKey!, Date.now(), 'explicit_leave');
          await db
            .update(gameParticipants)
            .set({ isRemoved: true })
            .where(and(eq(gameParticipants.roomId, room.id), eq(gameParticipants.participantKey, actorKey!)));
        }

        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: nextState.status,
            finishedAt: nextState.status === 'finished' ? new Date() : room.finishedAt,
            stateJson: nextState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        if (nextState.status === 'finished') {
          await persistFinishedRoomStats(updatedRoom, nextState);
        }

        realTimeHub.broadcastRoomState(code, buildRoomMeta(updatedRoom), nextState);
        return { status: 200, body: { ok: true, status: nextState.status } };
      });

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('POST /api/rooms/:code/leave failed:', error);
      res.status(500).json({ error: 'Could not leave game.' });
    }
  });

  router.get('/rooms/:code', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const participantKeyHeader =
        typeof req.headers['x-participant-key'] === 'string' ? req.headers['x-participant-key'] : null;

      let [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
      if (!room) {
        res.status(404).json({ error: 'Game not found.' });
        return;
      }

      let state = room.stateJson as unknown as AuthoritativeGameState;
      if (
        room.status !== 'finished' &&
        state.hostDisconnectDeadlineMs &&
        Date.now() >= state.hostDisconnectDeadlineMs
      ) {
        const expired = await realTimeHub.expireRoomIfTimedOut(code);
        if (expired) {
          room = expired.room;
          state = expired.state;
        }
      }

      // Verify caller identity before projecting questioner-only answer
      let verifiedViewerKey: string | null = null;
      if (req.dbUser) {
        verifiedViewerKey = `u_${req.dbUser.id}`;
      } else if (participantKeyHeader && typeof req.headers['x-guest-token'] === 'string') {
        const [guest] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(req.headers['x-guest-token'])))
          .limit(1);
        if (guest && `g_${guest.id}` === participantKeyHeader) {
          verifiedViewerKey = participantKeyHeader;
        }
      }

      const roomAwards =
        room.status === 'finished'
          ? computeGameAwards(state)
          : [];

      res.json({
        room: buildRoomMeta(room),
        viewerKey: verifiedViewerKey,
        isHost: Boolean(req.dbUser && room.hostUserId === req.dbUser.id),
        game: projectStateForParticipant(state, verifiedViewerKey),
        rankings: room.status === 'finished' ? computeRankings(state.participants) : undefined,
        awards: roomAwards,
      });
    } catch (error) {
      console.error('GET /api/rooms/:code failed:', error);
      res.status(500).json({ error: 'Failed to load game state.' });
    }
  });

  router.post('/rooms/:code/start', requireAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const result = await realTimeHub.withRoomLock(code, async () => {
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
        if (!room) return { status: 404, body: { error: 'Game not found.' } };
        if (room.hostUserId !== req.dbUser!.id && !req.isSuperAdmin) {
          return { status: 403, body: { error: 'Only the game host can start the game.' } };
        }
        if (room.status !== 'lobby') {
          return { status: 400, body: { error: 'Game has already started.' } };
        }

        const currentState = room.stateJson as unknown as AuthoritativeGameState;
        const activePlayers = currentState.participants.filter((p) => !p.isRemoved);
        if (activePlayers.length < 2) {
          return {
            status: 400,
            body: { error: 'At least 2 participants must join the game before starting.' },
          };
        }

        const initialCount =
          room.questionMode === 'fixed' ? room.targetQuestionCount ?? 20 : 10;

        const selectedQuestions = await selectMixedQuestions({
          courseId: room.courseId,
          topicIds: room.topicIdsJson ?? [],
          count: initialCount,
          targetUsage: 'game',
          allowAiSupplement: true,
        });

        const startedState = createInitialGameState({
          participants: activePlayers,
          questionQueue: selectedQuestions,
          questionMode: room.questionMode === 'fixed' ? 'fixed' : 'generate_as_we_go',
          targetQuestionCount: room.targetQuestionCount,
          hostKey: room.hostUserId ? `u_${room.hostUserId}` : activePlayers[0].key,
        });

        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: 'active',
            startedAt: new Date(),
            stateJson: startedState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        const roomMeta = buildRoomMeta(updatedRoom);
        realTimeHub.broadcastRoomState(code, roomMeta, startedState);

        return {
          status: 200,
          body: {
            room: roomMeta,
            game: projectStateForParticipant(startedState, `u_${req.dbUser!.id}`),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('POST /api/rooms/:code/start failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to start game.' });
    }
  });

  router.post('/rooms/:code/judge', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const schema = z.object({
        verdict: z.enum(['correct', 'wrong']),
        turnVersion: z.number().int().min(1),
        participantKey: z.string().optional(),
        guestToken: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verdict payload.' });
        return;
      }

      // Authenticate actor cleanly (registered account OR verified guest token)
      let actorKey: string | null = null;
      if (req.dbUser) {
        actorKey = `u_${req.dbUser.id}`;
      } else if (parsed.data.guestToken) {
        const [guest] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(parsed.data.guestToken)))
          .limit(1);
        if (guest) {
          actorKey = `g_${guest.id}`;
        }
      }

      if (!actorKey) {
        res.status(401).json({ error: 'Verified participant identity required to judge answers.' });
        return;
      }

      const result = await realTimeHub.withRoomLock(code, async () => {
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
        if (!room) return { status: 404, body: { error: 'Game not found.' } };

        const state = room.stateJson as unknown as AuthoritativeGameState;
        const judged = judgeAnswer(state, actorKey!, parsed.data.verdict, parsed.data.turnVersion);

        if (!judged.changed) {
          return { status: 409, body: { error: judged.reason ?? 'Action could not be applied.' } };
        }

        const nextStatus = judged.nextState.status;
        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: nextStatus,
            finishedAt: nextStatus === 'finished' ? new Date() : room.finishedAt,
            stateJson: judged.nextState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        if (nextStatus === 'finished') {
          await persistFinishedRoomStats(updatedRoom, judged.nextState);
        }

        const roomMeta = buildRoomMeta(updatedRoom);
        realTimeHub.broadcastRoomState(code, roomMeta, judged.nextState);

        if (needsBatchReplenishment(judged.nextState)) {
          realTimeHub.scheduleBatchReplenishment(
            updatedRoom.id,
            updatedRoom.code,
            updatedRoom.courseId,
            updatedRoom.topicIdsJson ?? []
          );
        }

        return {
          status: 200,
          body: {
            room: roomMeta,
            game: projectStateForParticipant(judged.nextState, actorKey),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('POST /api/rooms/:code/judge failed:', error);
      res.status(500).json({ error: 'Could not process verdict.' });
    }
  });

  router.post('/rooms/:code/control', requireAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const schema = z.object({
        action: z.enum(['pause', 'resume', 'end', 'remove']),
        targetParticipantKey: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid host control action.' });
        return;
      }

      const result = await realTimeHub.withRoomLock(code, async () => {
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, code)).limit(1);
        if (!room) return { status: 404, body: { error: 'Game not found.' } };
        if (room.hostUserId !== req.dbUser!.id && !req.isSuperAdmin) {
          return { status: 403, body: { error: 'Only the game host can perform this action.' } };
        }

        let state = room.stateJson as unknown as AuthoritativeGameState;
        if (parsed.data.action === 'pause' && state.status === 'active') {
          state = { ...state, status: 'paused', pausedByHostDisconnect: false, turnVersion: state.turnVersion + 1 };
        } else if (parsed.data.action === 'resume' && state.status === 'paused') {
          realTimeHub.clearHostExpiryTimer(code);
          state = {
            ...state,
            status: 'active',
            pausedByHostDisconnect: false,
            hostDisconnectedAtMs: null,
            hostDisconnectDeadlineMs: null,
            turnVersion: state.turnVersion + 1,
          };
        } else if (parsed.data.action === 'end') {
          realTimeHub.clearHostExpiryTimer(code);
          state = {
            ...state,
            status: 'finished',
            finishedAtMs: Date.now(),
            currentResponderKey: null,
            pausedByHostDisconnect: false,
            hostDisconnectDeadlineMs: null,
            endedReason: 'host_ended',
            turnVersion: state.turnVersion + 1,
          };
        } else if (parsed.data.action === 'remove' && parsed.data.targetParticipantKey) {
          realTimeHub.cancelDisconnectGrace(code, parsed.data.targetParticipantKey);
          state = removeParticipantFromGame(state, parsed.data.targetParticipantKey, Date.now(), 'removed');
          await db
            .update(gameParticipants)
            .set({ isRemoved: true })
            .where(
              and(
                eq(gameParticipants.roomId, room.id),
                eq(gameParticipants.participantKey, parsed.data.targetParticipantKey)
              )
            );
        }

        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: state.status,
            finishedAt: state.status === 'finished' ? new Date() : room.finishedAt,
            stateJson: state as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        if (state.status === 'finished') {
          await persistFinishedRoomStats(updatedRoom, state);
        }

        const roomMeta = buildRoomMeta(updatedRoom);
        realTimeHub.broadcastRoomState(code, roomMeta, state);

        return {
          status: 200,
          body: {
            room: roomMeta,
            game: projectStateForParticipant(state, `u_${req.dbUser!.id}`),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (error) {
      console.error('POST /api/rooms/:code/control failed:', error);
      res.status(500).json({ error: 'Host control action failed.' });
    }
  });

  // ===========================================================================
  // CBT PRACTICE SYSTEM (INDIVIDUAL & GROUP)
  // ===========================================================================

  router.post('/cbt/individual/start', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        topicIds: z.array(z.number().int().positive()).default([]),
        difficulty: z.enum(['all', 'easy', 'medium', 'hard']).default('all'),
        questionCount: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50)]).default(10),
        timed: z.boolean().default(true),
        durationMinutes: z.number().int().min(5).max(90).default(15),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid CBT configuration.' });
        return;
      }

      const courseId = await ensureSeeded();
      const selected = await selectMixedQuestions({
        courseId,
        topicIds: parsed.data.topicIds,
        difficulty: parsed.data.difficulty,
        count: parsed.data.questionCount,
        targetUsage: 'cbt',
        allowAiSupplement: true,
      });

      const [session] = await db
        .insert(cbtSessions)
        .values({
          courseId,
          mode: 'individual',
          hostUserId: req.dbUser?.id ?? null,
          title: `CSC 103 Practice CBT (${selected.length}Q)`,
          topicIdsJson: parsed.data.topicIds,
          difficulty: parsed.data.difficulty,
          questionCount: selected.length,
          durationMinutes: parsed.data.timed ? parsed.data.durationMinutes : 0,
          questionIdsJson: selected.map((q) => q.id),
          status: 'active',
          resultsReleased: false,
        })
        .returning();

      // Never leak correctOptionIndex before submission
      res.status(201).json({
        session: {
          id: session.id,
          title: session.title,
          questionCount: selected.length,
          durationMinutes: session.durationMinutes,
          timed: parsed.data.timed,
        },
        questions: selected.map((q) => ({
          id: q.id,
          topicId: q.topicId,
          topicTitle: q.topicTitle,
          lectureRef: q.lectureRef,
          difficulty: q.difficulty,
          questionText: q.questionText,
          options: q.options,
        })),
      });
    } catch (error) {
      console.error('POST /api/cbt/individual/start failed:', error);
      res.status(500).json({ error: 'Could not start CBT session.' });
    }
  });

  router.post('/cbt/individual/:id/submit', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params['id']);
      const schema = z.object({
        answers: z.record(z.string(), z.number().int().min(0).max(3)),
        durationSeconds: z.number().int().min(0).default(0),
        guestToken: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || !Number.isInteger(sessionId)) {
        res.status(400).json({ error: 'Invalid CBT submission.' });
        return;
      }

      const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.id, sessionId)).limit(1);
      if (!session) {
        res.status(404).json({ error: 'CBT session not found.' });
        return;
      }

      const qIds = session.questionIdsJson ?? [];
      const qRows = qIds.length > 0 ? await db.select().from(questions).where(inArray(questions.id, qIds)) : [];
      const topicRows = await db.select().from(topics).where(eq(topics.courseId, session.courseId));
      const topicMap = new Map(topicRows.map((t) => [t.id, t.title]));
      const qMap = new Map(qRows.map((q) => [q.id, q]));

      const orderedQuestions = qIds
        .map((id) => qMap.get(id))
        .filter((q): q is typeof questions.$inferSelect => Boolean(q))
        .map((q) => ({
          id: q.id,
          topicId: q.topicId,
          topicTitle: topicMap.get(q.topicId) ?? 'CSC 103',
          questionText: q.questionText,
          options: Array.isArray(q.optionsJson) && q.optionsJson.length === 4 ? q.optionsJson : [q.answerText, 'Option B', 'Option C', 'Option D'],
          correctOptionIndex: q.correctOptionIndex ?? 0,
          explanation: q.explanation,
          lectureRef: q.lectureRef,
        }));

      const graded = gradeCbtSubmission(orderedQuestions, parsed.data.answers);

      let guestId: number | null = null;
      if (!req.dbUser && parsed.data.guestToken) {
        const [g] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.tokenHash, hashValue(parsed.data.guestToken)))
          .limit(1);
        guestId = g?.id ?? null;
      }

      const email = req.dbUser?.email.toLowerCase() ?? `local_${session.id}_${Date.now()}@offline.local`;
      const displayName = req.dbUser?.displayName ?? 'Student';

      await db
        .insert(cbtSubmissions)
        .values({
          sessionId: session.id,
          userId: req.dbUser?.id ?? null,
          guestIdentityId: guestId,
          displayName,
          email,
          answersJson: parsed.data.answers,
          score: graded.score,
          totalQuestions: graded.totalQuestions,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          percentage: graded.percentage,
          topicBreakdownJson: graded.topicBreakdown.map((t) => ({
            topicId: t.topicId,
            topicTitle: t.topicTitle,
            correct: t.correct,
            total: t.total,
          })),
          durationSeconds: parsed.data.durationSeconds,
          isSubmitted: true,
          submittedAt: new Date(),
        })
        .onConflictDoNothing();

      await db
        .update(cbtSessions)
        .set({ status: 'closed', resultsReleased: true, endedAt: new Date() })
        .where(eq(cbtSessions.id, session.id));

      // Award Consistent Learner for registered users after >= 2 CBT tests
      if (req.dbUser) {
        const [{ total }] = await db
          .select({ total: count() })
          .from(cbtSubmissions)
          .where(and(eq(cbtSubmissions.userId, req.dbUser.id), eq(cbtSubmissions.isSubmitted, true)));
        if (total >= 2) {
          const existing = await db
            .select()
            .from(awards)
            .where(and(eq(awards.userId, req.dbUser.id), eq(awards.awardCode, 'consistent_learner')))
            .limit(1);
          if (existing.length === 0) {
            await db.insert(awards).values({
              userId: req.dbUser.id,
              guestIdentityId: null,
              awardCode: 'consistent_learner',
              title: 'Consistent Learner',
              description: 'Completed multiple CSC 103 CBT practice exams.',
              tier: 'gold',
              sourceType: 'cbt',
              sourceId: String(session.id),
            });
          }
        }
      }

      res.json({ result: graded });
    } catch (error) {
      console.error('POST /api/cbt/individual/:id/submit failed:', error);
      res.status(500).json({ error: 'Could not grade CBT submission.' });
    }
  });

  router.get('/cbt/group', async (_req, res) => {
    try {
      const list = await db
        .select()
        .from(cbtSessions)
        .where(and(eq(cbtSessions.mode, 'group'), inArray(cbtSessions.status, ['lobby', 'active'])))
        .orderBy(desc(cbtSessions.createdAt))
        .limit(20);

      res.json({
        sessions: list.map((s) => ({
          id: s.id,
          code: s.code,
          title: s.title,
          hostDisplayName: s.hostDisplayName,
          questionCount: s.questionCount,
          durationMinutes: s.durationMinutes,
          maxParticipants: s.maxParticipants,
          status: s.status,
          resultsReleased: s.resultsReleased,
          hasPin: Boolean(s.accessPinHash),
          createdAt: s.createdAt,
        })),
      });
    } catch (error) {
      console.error('GET /api/cbt/group failed:', error);
      res.status(500).json({ error: 'Failed to load group CBT sessions.' });
    }
  });

  router.post('/cbt/group', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        title: z.string().min(2).max(80),
        topicIds: z.array(z.number().int().positive()).default([]),
        questionCount: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50)]).default(20),
        durationMinutes: z.number().int().min(5).max(120).default(20),
        maxParticipants: z.number().int().min(2).max(50).default(50),
        accessPin: z.string().max(12).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid Group CBT configuration.' });
        return;
      }

      const courseId = await ensureSeeded();
      const selected = await selectMixedQuestions({
        courseId,
        topicIds: parsed.data.topicIds,
        count: parsed.data.questionCount,
        targetUsage: 'cbt',
        allowAiSupplement: true,
      });

      const code = generateRoomCode();
      const [session] = await db
        .insert(cbtSessions)
        .values({
          code,
          courseId,
          mode: 'group',
          hostUserId: req.dbUser!.id,
          hostDisplayName: req.dbUser!.displayName,
          title: parsed.data.title.trim(),
          topicIdsJson: parsed.data.topicIds,
          difficulty: 'all',
          questionCount: selected.length,
          durationMinutes: parsed.data.durationMinutes,
          maxParticipants: parsed.data.maxParticipants,
          accessPinHash: parsed.data.accessPin?.trim() ? hashValue(parsed.data.accessPin.trim()) : null,
          questionIdsJson: selected.map((q) => q.id),
          status: 'active',
          resultsReleased: false,
        })
        .returning();

      res.status(201).json({
        session: {
          id: session.id,
          code: session.code,
          title: session.title,
          hostDisplayName: session.hostDisplayName,
          questionCount: session.questionCount,
          durationMinutes: session.durationMinutes,
          status: session.status,
          resultsReleased: session.resultsReleased,
        },
      });
    } catch (error) {
      console.error('POST /api/cbt/group failed:', error);
      res.status(500).json({ error: 'Could not create Group CBT session.' });
    }
  });

  router.post('/cbt/group/:code/join', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const schema = z.object({
        displayName: z.string().min(2).max(40).optional(),
        email: z.string().email().optional(),
        accessPin: z.string().max(12).optional(),
        guestToken: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid display name and email are required.' });
        return;
      }

      const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.code, code)).limit(1);
      if (!session) {
        res.status(404).json({ error: 'Group CBT session not found.' });
        return;
      }
      if (session.accessPinHash) {
        const pin = parsed.data.accessPin?.trim() ?? '';
        if (!pin || hashValue(pin) !== session.accessPinHash) {
          res.status(403).json({ error: 'Invalid session access PIN.' });
          return;
        }
      }

      const email = req.dbUser ? req.dbUser.email.toLowerCase() : parsed.data.email?.trim().toLowerCase();
      const displayName = req.dbUser ? req.dbUser.displayName : parsed.data.displayName?.trim();
      if (!email || !displayName) {
        res.status(400).json({ error: 'Display name and email are required to join.' });
        return;
      }

      const existing = await db
        .select()
        .from(cbtSubmissions)
        .where(and(eq(cbtSubmissions.sessionId, session.id), eq(cbtSubmissions.email, email)))
        .limit(1);

      let submission = existing[0];
      let guestTokenOut: string | null = parsed.data.guestToken ?? null;

      if (submission) {
        const isSameUser = Boolean(req.dbUser && submission.userId === req.dbUser.id);
        let isSameGuest = false;
        if (!req.dbUser && parsed.data.guestToken && submission.guestIdentityId) {
          const [g] = await db
            .select()
            .from(guestIdentities)
            .where(eq(guestIdentities.id, submission.guestIdentityId))
            .limit(1);
          if (g && g.tokenHash === hashValue(parsed.data.guestToken)) isSameGuest = true;
        }
        if (!isSameUser && !isSameGuest) {
          res.status(409).json({
            error:
              'This email is already registered in this Group CBT session. Please continue on your original session.',
          });
          return;
        }
      } else {
        const [{ total }] = await db
          .select({ total: count() })
          .from(cbtSubmissions)
          .where(eq(cbtSubmissions.sessionId, session.id));
        if (total >= session.maxParticipants) {
          res.status(400).json({ error: 'This Group CBT session is full.' });
          return;
        }

        let guestId: number | null = null;
        if (!req.dbUser) {
          const resolved = await resolveOrCreateGuest(email, displayName, parsed.data.guestToken);
          guestId = resolved.guest.id;
          guestTokenOut = resolved.guestToken;
        }

        const [created] = await db
          .insert(cbtSubmissions)
          .values({
            sessionId: session.id,
            userId: req.dbUser?.id ?? null,
            guestIdentityId: guestId,
            displayName,
            email,
            totalQuestions: session.questionCount,
            isSubmitted: false,
          })
          .returning();
        submission = created;
      }

      const qIds = session.questionIdsJson ?? [];
      const qRows = qIds.length > 0 ? await db.select().from(questions).where(inArray(questions.id, qIds)) : [];
      const topicRows = await db.select().from(topics).where(eq(topics.courseId, session.courseId));
      const topicMap = new Map(topicRows.map((t) => [t.id, t.title]));
      const qMap = new Map(qRows.map((q) => [q.id, q]));

      const orderedQuestions = qIds
        .map((id) => qMap.get(id))
        .filter((q): q is typeof questions.$inferSelect => Boolean(q))
        .map((q) => ({
          id: q.id,
          topicId: q.topicId,
          topicTitle: topicMap.get(q.topicId) ?? 'CSC 103',
          lectureRef: q.lectureRef,
          difficulty: q.difficulty,
          questionText: q.questionText,
          options: Array.isArray(q.optionsJson) && q.optionsJson.length === 4 ? q.optionsJson : [q.answerText, 'Option B', 'Option C', 'Option D'],
        }));

      res.json({
        session: {
          id: session.id,
          code: session.code,
          title: session.title,
          hostDisplayName: session.hostDisplayName,
          questionCount: orderedQuestions.length,
          durationMinutes: session.durationMinutes,
          status: session.status,
          resultsReleased: session.resultsReleased,
          isHost: Boolean(req.dbUser && session.hostUserId === req.dbUser.id),
        },
        submissionId: submission.id,
        isSubmitted: submission.isSubmitted,
        guestToken: guestTokenOut,
        questions: orderedQuestions,
      });
    } catch (error) {
      console.error('POST /api/cbt/group/:code/join failed:', error);
      res.status(500).json({ error: 'Could not join Group CBT session.' });
    }
  });

  router.post('/cbt/group/:code/submit', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const schema = z.object({
        submissionId: z.number().int().positive(),
        answers: z.record(z.string(), z.number().int().min(0).max(3)),
        durationSeconds: z.number().int().min(0).default(0),
        guestToken: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid Group CBT submission.' });
        return;
      }

      const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.code, code)).limit(1);
      if (!session) {
        res.status(404).json({ error: 'Group CBT session not found.' });
        return;
      }

      const [sub] = await db
        .select()
        .from(cbtSubmissions)
        .where(and(eq(cbtSubmissions.id, parsed.data.submissionId), eq(cbtSubmissions.sessionId, session.id)))
        .limit(1);

      if (!sub) {
        res.status(404).json({ error: 'Submission record not found.' });
        return;
      }

      // Verify ownership
      let authorized = Boolean(req.dbUser && sub.userId === req.dbUser.id);
      if (!authorized && parsed.data.guestToken && sub.guestIdentityId) {
        const [g] = await db
          .select()
          .from(guestIdentities)
          .where(eq(guestIdentities.id, sub.guestIdentityId))
          .limit(1);
        if (g && g.tokenHash === hashValue(parsed.data.guestToken)) authorized = true;
      }
      if (!authorized) {
        res.status(403).json({ error: 'You are not authorized to submit for this participant.' });
        return;
      }

      // Prevent changing submitted answers
      if (sub.isSubmitted) {
        res.status(409).json({ error: 'Your answers have already been submitted and locked.' });
        return;
      }

      const qIds = session.questionIdsJson ?? [];
      const qRows = qIds.length > 0 ? await db.select().from(questions).where(inArray(questions.id, qIds)) : [];
      const topicRows = await db.select().from(topics).where(eq(topics.courseId, session.courseId));
      const topicMap = new Map(topicRows.map((t) => [t.id, t.title]));
      const qMap = new Map(qRows.map((q) => [q.id, q]));

      const orderedQuestions = qIds
        .map((id) => qMap.get(id))
        .filter((q): q is typeof questions.$inferSelect => Boolean(q))
        .map((q) => ({
          id: q.id,
          topicId: q.topicId,
          topicTitle: topicMap.get(q.topicId) ?? 'CSC 103',
          questionText: q.questionText,
          options: Array.isArray(q.optionsJson) && q.optionsJson.length === 4 ? q.optionsJson : [q.answerText, 'Option B', 'Option C', 'Option D'],
          correctOptionIndex: q.correctOptionIndex ?? 0,
          explanation: q.explanation,
          lectureRef: q.lectureRef,
        }));

      const graded = gradeCbtSubmission(orderedQuestions, parsed.data.answers);

      await db
        .update(cbtSubmissions)
        .set({
          answersJson: parsed.data.answers,
          score: graded.score,
          totalQuestions: graded.totalQuestions,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          percentage: graded.percentage,
          topicBreakdownJson: graded.topicBreakdown.map((t) => ({
            topicId: t.topicId,
            topicTitle: t.topicTitle,
            correct: t.correct,
            total: t.total,
          })),
          durationSeconds: parsed.data.durationSeconds,
          isSubmitted: true,
          submittedAt: new Date(),
        })
        .where(eq(cbtSubmissions.id, sub.id));

      const allSubs = await db.select().from(cbtSubmissions).where(eq(cbtSubmissions.sessionId, session.id));
      const leaderboard = rankGroupCbtSubmissions(
        allSubs.map((s) => ({
          id: s.id,
          displayName: s.displayName,
          score: s.score,
          totalQuestions: s.totalQuestions,
          percentage: s.percentage,
          correctCount: s.correctCount,
          incorrectCount: s.incorrectCount,
          unansweredCount: s.unansweredCount,
          durationSeconds: s.durationSeconds,
          isSubmitted: s.isSubmitted,
        }))
      );

      realTimeHub.broadcastCbtEvent(code, 'cbt:update', {
        status: session.status,
        resultsReleased: session.resultsReleased,
        leaderboard,
      });

      res.json({
        summary: {
          score: graded.score,
          totalQuestions: graded.totalQuestions,
          percentage: graded.percentage,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          topicBreakdown: graded.topicBreakdown,
        },
        // Do NOT reveal correct answers before session closes or host releases results
        detailedReview: session.resultsReleased ? graded.detailedReview : null,
        leaderboard,
      });
    } catch (error) {
      console.error('POST /api/cbt/group/:code/submit failed:', error);
      res.status(500).json({ error: 'Could not grade Group CBT submission.' });
    }
  });

  router.get('/cbt/group/:code', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.code, code)).limit(1);
      if (!session) {
        res.status(404).json({ error: 'Group CBT session not found.' });
        return;
      }

      const allSubs = await db.select().from(cbtSubmissions).where(eq(cbtSubmissions.sessionId, session.id));
      const leaderboard = rankGroupCbtSubmissions(
        allSubs.map((s) => ({
          id: s.id,
          displayName: s.displayName,
          score: s.score,
          totalQuestions: s.totalQuestions,
          percentage: s.percentage,
          correctCount: s.correctCount,
          incorrectCount: s.incorrectCount,
          unansweredCount: s.unansweredCount,
          durationSeconds: s.durationSeconds,
          isSubmitted: s.isSubmitted,
        }))
      );

      let releasedSolutions = null;
      if (session.resultsReleased) {
        const qIds = session.questionIdsJson ?? [];
        const qRows = qIds.length > 0 ? await db.select().from(questions).where(inArray(questions.id, qIds)) : [];
        const qMap = new Map(qRows.map((q) => [q.id, q]));
        releasedSolutions = qIds
          .map((id) => qMap.get(id))
          .filter((q): q is typeof questions.$inferSelect => Boolean(q))
          .map((q) => ({
            id: q.id,
            questionText: q.questionText,
            options: q.optionsJson ?? [],
            correctOptionIndex: q.correctOptionIndex ?? 0,
            explanation: q.explanation,
          }));
      }

      res.json({
        session: {
          id: session.id,
          code: session.code,
          title: session.title,
          hostDisplayName: session.hostDisplayName,
          questionCount: session.questionCount,
          durationMinutes: session.durationMinutes,
          status: session.status,
          resultsReleased: session.resultsReleased,
          isHost: Boolean(req.dbUser && session.hostUserId === req.dbUser.id),
        },
        leaderboard,
        releasedSolutions,
      });
    } catch (error) {
      console.error('GET /api/cbt/group/:code failed:', error);
      res.status(500).json({ error: 'Failed to load Group CBT session.' });
    }
  });

  router.post('/cbt/group/:code/release', requireAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params['code'] || '').trim().toUpperCase();
      const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.code, code)).limit(1);
      if (!session) {
        res.status(404).json({ error: 'Group CBT session not found.' });
        return;
      }
      if (session.hostUserId !== req.dbUser!.id && !req.isSuperAdmin) {
        res.status(403).json({ error: 'Only the host can close the test and release results.' });
        return;
      }

      await db
        .update(cbtSessions)
        .set({ status: 'closed', resultsReleased: true, endedAt: new Date() })
        .where(eq(cbtSessions.id, session.id));

      const allSubs = await db.select().from(cbtSubmissions).where(eq(cbtSubmissions.sessionId, session.id));
      const leaderboard = rankGroupCbtSubmissions(
        allSubs.map((s) => ({
          id: s.id,
          displayName: s.displayName,
          score: s.score,
          totalQuestions: s.totalQuestions,
          percentage: s.percentage,
          correctCount: s.correctCount,
          incorrectCount: s.incorrectCount,
          unansweredCount: s.unansweredCount,
          durationSeconds: s.durationSeconds,
          isSubmitted: s.isSubmitted,
        }))
      );

      realTimeHub.broadcastCbtEvent(code, 'cbt:released', {
        status: 'closed',
        resultsReleased: true,
        leaderboard,
      });

      res.json({ ok: true, leaderboard });
    } catch (error) {
      console.error('POST /api/cbt/group/:code/release failed:', error);
      res.status(500).json({ error: 'Failed to release results.' });
    }
  });

  // ===========================================================================
  // SUPER-ADMIN DASHBOARD (STRICTLY PROTECTED BY requireSuperAdmin)
  // ===========================================================================

  router.get('/admin/overview', requireSuperAdmin, async (_req, res) => {
    try {
      const [
        [{ totalUsers }],
        [{ totalGuests }],
        [{ totalRooms }],
        [{ activeRooms }],
        [{ totalCbt }],
        [{ totalQuestions }],
        [{ approvedQuestions }],
        [{ pendingQuestions }],
        [{ processedDocs }],
      ] = await Promise.all([
        db.select({ totalUsers: count() }).from(users),
        db.select({ totalGuests: count() }).from(guestIdentities),
        db.select({ totalRooms: count() }).from(gameRooms),
        db.select({ activeRooms: count() }).from(gameRooms).where(inArray(gameRooms.status, ['lobby', 'active', 'paused'])),
        db.select({ totalCbt: count() }).from(cbtSessions),
        db.select({ totalQuestions: count() }).from(questions),
        db.select({ approvedQuestions: count() }).from(questions).where(eq(questions.approvalStatus, 'approved')),
        db.select({ pendingQuestions: count() }).from(questions).where(eq(questions.approvalStatus, 'pending_review')),
        db.select({ processedDocs: count() }).from(courseDocuments).where(inArray(courseDocuments.status, ['extracted', 'approved', 'needs_review'])),
      ]);

      const recentAiLogs = await db
        .select()
        .from(aiGenerationLogs)
        .orderBy(desc(aiGenerationLogs.createdAt))
        .limit(15);

      res.json({
        metrics: {
          totalUsers: Number(totalUsers),
          totalGuests: Number(totalGuests),
          totalRooms: Number(totalRooms),
          activeRooms: Number(activeRooms),
          totalCbt: Number(totalCbt),
          totalQuestions: Number(totalQuestions),
          approvedQuestions: Number(approvedQuestions),
          pendingQuestions: Number(pendingQuestions),
          processedDocs: Number(processedDocs),
        },
        recentAiLogs,
      });
    } catch (error) {
      console.error('GET /api/admin/overview failed:', error);
      res.status(500).json({ error: 'Failed to load admin overview.' });
    }
  });

  router.get('/admin/users', requireSuperAdmin, async (_req, res) => {
    try {
      const [allUsers, gameStats, cbtStats, flashcardStats] = await Promise.all([
        db.select().from(users).orderBy(desc(users.updatedAt)),
        db
          .select({
            userId: gameParticipants.userId,
            gamesPlayed: sql<number>`CAST(COUNT(${gameParticipants.id}) AS INTEGER)`,
            gamePoints: sql<number>`CAST(COALESCE(SUM(${gameParticipants.score}), 0) AS INTEGER)`,
            lastGameAt: sql<string | null>`MAX(${gameParticipants.joinedAt})`,
          })
          .from(gameParticipants)
          .where(sql`${gameParticipants.userId} IS NOT NULL`)
          .groupBy(gameParticipants.userId),
        db
          .select({
            userId: cbtSubmissions.userId,
            cbtCompleted: sql<number>`CAST(COUNT(${cbtSubmissions.id}) AS INTEGER)`,
            cbtPoints: sql<number>`CAST(COALESCE(SUM(${cbtSubmissions.score}), 0) AS INTEGER)`,
            lastCbtAt: sql<string | null>`MAX(COALESCE(${cbtSubmissions.submittedAt}, ${cbtSubmissions.createdAt}))`,
          })
          .from(cbtSubmissions)
          .where(and(sql`${cbtSubmissions.userId} IS NOT NULL`, eq(cbtSubmissions.isSubmitted, true)))
          .groupBy(cbtSubmissions.userId),
        db
          .select({
            userId: userFlashcardProgress.userId,
            cardsStudied: sql<number>`CAST(COUNT(${userFlashcardProgress.id}) AS INTEGER)`,
            lastCardAt: sql<string | null>`MAX(${userFlashcardProgress.updatedAt})`,
          })
          .from(userFlashcardProgress)
          .groupBy(userFlashcardProgress.userId),
      ]);

      const gameByUser = new Map<number, (typeof gameStats)[number]>();
      for (const row of gameStats) {
        if (row.userId != null) gameByUser.set(row.userId, row);
      }
      const cbtByUser = new Map<number, (typeof cbtStats)[number]>();
      for (const row of cbtStats) {
        if (row.userId != null) cbtByUser.set(row.userId, row);
      }
      const cardByUser = new Map<number, (typeof flashcardStats)[number]>();
      for (const row of flashcardStats) {
        if (row.userId != null) cardByUser.set(row.userId, row);
      }

      const nowMs = Date.now();

      const enriched = allUsers.map((u) => {
        const g = gameByUser.get(u.id);
        const c = cbtByUser.get(u.id);
        const f = cardByUser.get(u.id);

        const gamesPlayed = Number(g?.gamesPlayed ?? 0);
        const gamePoints = Number(g?.gamePoints ?? 0);
        const cbtCompleted = Number(c?.cbtCompleted ?? 0);
        const cbtPoints = Number(c?.cbtPoints ?? 0);
        const cardsStudied = Number(f?.cardsStudied ?? 0);

        const candidateTimestamps = [
          u.updatedAt ? new Date(u.updatedAt).getTime() : 0,
          u.createdAt ? new Date(u.createdAt).getTime() : 0,
          getUserLastActiveMs(u.id) ?? 0,
          g?.lastGameAt ? Date.parse(String(g.lastGameAt)) : 0,
          c?.lastCbtAt ? Date.parse(String(c.lastCbtAt)) : 0,
          f?.lastCardAt ? Date.parse(String(f.lastCardAt)) : 0,
        ].filter((ts) => Number.isFinite(ts) && ts > 0);

        const maxTs = candidateTimestamps.length > 0 ? Math.max(...candidateTimestamps) : null;
        const lastSeenAt = maxTs ? new Date(maxTs).toISOString() : null;
        const isActive = isUserActiveRecently(lastSeenAt, nowMs);

        return {
          id: u.id,
          displayName: u.displayName,
          email: u.email,
          avatarUrl: u.avatarUrl,
          role: u.role,
          currentPoints: gamePoints + cbtPoints,
          gamePoints,
          cbtPoints,
          mostUsedFeature: computeMostUsedFeature({ gamesPlayed, cbtCompleted, cardsStudied }),
          gamesPlayed,
          cbtCompleted,
          cardsStudied,
          lastSeenAt,
          isActive,
          createdAt: u.createdAt,
        };
      });

      enriched.sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        const tsA = a.lastSeenAt ? Date.parse(a.lastSeenAt) : 0;
        const tsB = b.lastSeenAt ? Date.parse(b.lastSeenAt) : 0;
        return tsB - tsA;
      });

      res.json({
        summary: {
          totalUsers: enriched.length,
          activeNow: enriched.filter((u) => u.isActive).length,
          totalPoints: enriched.reduce((acc, u) => acc + u.currentPoints, 0),
        },
        users: enriched,
      });
    } catch (error) {
      console.error('GET /api/admin/users failed:', error);
      res.status(500).json({ error: 'Failed to load registered users.' });
    }
  });

  router.get('/admin/documents', requireSuperAdmin, async (_req, res) => {
    try {
      await ensureSeeded();
      const docs = await db.select().from(courseDocuments).orderBy(courseDocuments.id);
      res.json({
        documents: docs.map((d) => ({
          id: d.id,
          title: d.title,
          originalFilename: d.fileName,
          fileSizeBytes: d.fileSize,
          pageCount: d.pageCount,
          status: d.status,
          isApproved: d.isApproved,
          hasDiagramsOrTables: Boolean(
            d.extractionNotes && /diagram|table|review flagged/i.test(d.extractionNotes)
          ),
          reviewNotes: d.extractionNotes,
          extractedText: d.extractedText,
          createdAt: d.createdAt,
        })),
      });
    } catch (error) {
      console.error('GET /api/admin/documents failed:', error);
      res.status(500).json({ error: 'Failed to load course documents.' });
    }
  });

  router.post(
    '/admin/documents/upload',
    requireSuperAdmin,
    upload.single('file'),
    async (req: AuthRequest, res) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'Please select a PDF course document to upload.' });
          return;
        }
        const courseId = await ensureSeeded();
        const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : req.file.originalname;

        const saved = await saveUploadedCourseDocument({
          courseId,
          title,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          buffer: req.file.buffer,
          uploadedByUserId: req.dbUser!.id,
        });

        res.status(saved.duplicate ? 200 : 201).json(saved);
      } catch (error) {
        console.error('POST /api/admin/documents/upload failed:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Upload failed.' });
      }
    }
  );

  router.post('/admin/documents/:id/process', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const result = await processCourseDocument(id, 'CSC 103');
      res.json(result);
    } catch (error) {
      console.error('POST /api/admin/documents/:id/process failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Document processing failed.' });
    }
  });

  router.post('/admin/documents/:id/approve', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const [updated] = await db
        .update(courseDocuments)
        .set({ isApproved: true, status: 'approved', updatedAt: new Date() })
        .where(eq(courseDocuments.id, id))
        .returning();
      res.json({ document: updated });
    } catch (error) {
      console.error('POST /api/admin/documents/:id/approve failed:', error);
      res.status(500).json({ error: 'Failed to approve document.' });
    }
  });

  router.delete('/admin/documents/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      await deleteCourseDocumentOriginal(id);
      res.json({ ok: true, message: 'Original file removed from private storage while retaining extracted knowledge.' });
    } catch (error) {
      console.error('DELETE /api/admin/documents/:id failed:', error);
      res.status(500).json({ error: 'Failed to remove document.' });
    }
  });

  router.get('/admin/knowledge', requireSuperAdmin, async (_req, res) => {
    try {
      const [lectureList, topicList, chunkList] = await Promise.all([
        db.select().from(lectures).orderBy(lectures.lectureNumber),
        db.select().from(topics),
        db.select().from(knowledgeChunks).orderBy(desc(knowledgeChunks.updatedAt)).limit(100),
      ]);
      res.json({ lectures: lectureList, topics: topicList, chunks: chunkList });
    } catch (error) {
      console.error('GET /api/admin/knowledge failed:', error);
      res.status(500).json({ error: 'Failed to load knowledge base.' });
    }
  });

  router.patch('/admin/knowledge/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        heading: z.string().min(2).max(200).optional(),
        content: z.string().min(10).optional(),
        needsReview: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || !Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid knowledge chunk edit.' });
        return;
      }

      const [updated] = await db
        .update(knowledgeChunks)
        .set({
          ...(parsed.data.heading ? { heading: parsed.data.heading.trim() } : {}),
          ...(parsed.data.content ? { content: parsed.data.content.trim() } : {}),
          ...(parsed.data.needsReview !== undefined ? { needsReview: parsed.data.needsReview } : {}),
          updatedAt: new Date(),
        })
        .where(eq(knowledgeChunks.id, id))
        .returning();

      res.json({ chunk: updated });
    } catch (error) {
      console.error('PATCH /api/admin/knowledge/:id failed:', error);
      res.status(500).json({ error: 'Failed to update knowledge chunk.' });
    }
  });

  router.get('/admin/questions', requireSuperAdmin, async (req, res) => {
    try {
      const status = typeof req.query['status'] === 'string' ? req.query['status'] : 'all';
      const topicId = req.query['topicId'] ? Number(req.query['topicId']) : null;
      const difficulty = typeof req.query['difficulty'] === 'string' ? req.query['difficulty'] : 'all';

      const conds = [];
      if (status !== 'all') conds.push(eq(questions.approvalStatus, status));
      if (topicId) conds.push(eq(questions.topicId, topicId));
      if (difficulty !== 'all') conds.push(eq(questions.difficulty, difficulty));

      const rows = await db
        .select()
        .from(questions)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(questions.createdAt))
        .limit(120);

      res.json({ questions: rows });
    } catch (error) {
      console.error('GET /api/admin/questions failed:', error);
      res.status(500).json({ error: 'Failed to load questions.' });
    }
  });

  router.patch('/admin/questions/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        questionText: z.string().min(5).optional(),
        answerText: z.string().min(1).optional(),
        explanation: z.string().optional(),
        difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
        approvalStatus: z.enum(['approved', 'pending_review', 'rejected']).optional(),
        options: z.array(z.string()).length(4).optional(),
        correctOptionIndex: z.number().int().min(0).max(3).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || !Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid question update.' });
        return;
      }

      const [updated] = await db
        .update(questions)
        .set({
          ...(parsed.data.questionText
            ? {
                questionText: parsed.data.questionText.trim(),
                similarityHash: computeSimilarityHash(parsed.data.questionText),
              }
            : {}),
          ...(parsed.data.answerText ? { answerText: parsed.data.answerText.trim() } : {}),
          ...(parsed.data.explanation !== undefined ? { explanation: parsed.data.explanation.trim() } : {}),
          ...(parsed.data.difficulty ? { difficulty: parsed.data.difficulty } : {}),
          ...(parsed.data.approvalStatus ? { approvalStatus: parsed.data.approvalStatus } : {}),
          ...(parsed.data.options ? { optionsJson: parsed.data.options } : {}),
          ...(parsed.data.correctOptionIndex !== undefined
            ? { correctOptionIndex: parsed.data.correctOptionIndex }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(questions.id, id))
        .returning();

      res.json({ question: updated });
    } catch (error) {
      console.error('PATCH /api/admin/questions/:id failed:', error);
      res.status(500).json({ error: 'Failed to update question.' });
    }
  });

  router.delete('/admin/questions/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params['id']);
      await db.delete(questions).where(eq(questions.id, id));
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/admin/questions/:id failed:', error);
      res.status(500).json({ error: 'Failed to delete question.' });
    }
  });

  router.post('/admin/questions/generate-batch', requireSuperAdmin, async (req, res) => {
    try {
      const schema = z.object({
        topicId: z.number().int().positive().optional(),
        count: z.number().int().min(5).max(20).default(10),
        targetUsage: z.enum(['game', 'cbt', 'flashcard']).default('game'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid batch generation parameters.' });
        return;
      }

      const courseId = await ensureSeeded();
      const result = await generateAndStoreQuestionBatch({
        courseId,
        topicId: parsed.data.topicId,
        count: parsed.data.count,
        targetUsage: parsed.data.targetUsage,
        autoApproveValidated: false, // Admin reviews generated batches
      });
      res.json(result);
    } catch (error) {
      console.error('POST /api/admin/questions/generate-batch failed:', error);
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Batch generation failed.',
      });
    }
  });

  router.get('/admin/rooms', requireSuperAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(gameRooms).orderBy(desc(gameRooms.createdAt)).limit(40);
      res.json({ rooms: rows.map((r) => buildRoomMeta(r)) });
    } catch (error) {
      console.error('GET /api/admin/rooms failed:', error);
      res.status(500).json({ error: 'Failed to load games.' });
    }
  });

  router.get('/admin/settings', requireSuperAdmin, async (_req, res) => {
    try {
      const aiConfig = await getAiProviderConfig();
      const availability = getProviderAvailability();
      const [limitsRow] = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'platform_limits'))
        .limit(1);

      res.json({
        aiConfig,
        providerAvailability: availability,
        platformLimits: limitsRow?.valueJson ?? {
          maxRoomParticipants: 30,
          maxGroupCbtParticipants: 50,
          defaultFixedQuestionCount: 20,
          defaultCbtDurationMinutes: 15,
        },
        superAdminConfigured: Boolean(process.env['SUPER_ADMIN_EMAIL']?.trim()),
      });
    } catch (error) {
      console.error('GET /api/admin/settings failed:', error);
      res.status(500).json({ error: 'Failed to load platform settings.' });
    }
  });

  router.put('/admin/settings', requireSuperAdmin, async (req, res) => {
    try {
      const schema = z.object({
        aiConfig: z
          .object({
            priority: z.array(z.enum(['gemini', 'openrouter', 'groq'])).min(1),
            models: z.record(z.string(), z.string()),
            maxBatchSize: z.number().int().min(5).max(30),
            dailyGenerationLimit: z.number().int().min(10).max(5000),
          })
          .optional(),
        platformLimits: z
          .object({
            maxRoomParticipants: z.number().int().min(2).max(50),
            maxGroupCbtParticipants: z.number().int().min(2).max(100),
            defaultFixedQuestionCount: z.number().int().min(10).max(50),
            defaultCbtDurationMinutes: z.number().int().min(5).max(120),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid settings update.' });
        return;
      }

      if (parsed.data.aiConfig) {
        await db
          .insert(platformSettings)
          .values({ key: 'ai_providers', valueJson: parsed.data.aiConfig, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: platformSettings.key,
            set: { valueJson: parsed.data.aiConfig, updatedAt: new Date() },
          });
      }
      if (parsed.data.platformLimits) {
        await db
          .insert(platformSettings)
          .values({ key: 'platform_limits', valueJson: parsed.data.platformLimits, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: platformSettings.key,
            set: { valueJson: parsed.data.platformLimits, updatedAt: new Date() },
          });
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('PUT /api/admin/settings failed:', error);
      res.status(500).json({ error: 'Failed to save platform settings.' });
    }
  });

  router.post('/admin/ai/test', requireSuperAdmin, async (req, res) => {
    try {
      const provider = req.body?.provider as AiProviderId;
      if (!['gemini', 'openrouter', 'groq'].includes(provider)) {
        res.status(400).json({ error: 'Invalid AI provider.' });
        return;
      }
      const result = await testProviderConnection(provider);
      res.json(result);
    } catch (error) {
      console.error('POST /api/admin/ai/test failed:', error);
      res.status(500).json({ error: 'Connection test failed.' });
    }
  });

  return router;
}

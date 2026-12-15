import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('student'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const guestIdentities = pgTable(
  'guest_identities',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    claimedByUserId: integer('claimed_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('guest_identities_email_idx').on(t.email)]
);

export const courseDocuments = pgTable(
  'course_documents',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    fileHash: text('file_hash').notNull(),
    storagePath: text('storage_path'),
    mimeType: text('mime_type').notNull().default('application/pdf'),
    fileSize: integer('file_size').notNull().default(0),
    status: text('status').notNull().default('uploaded'),
    extractedText: text('extracted_text'),
    extractionNotes: text('extraction_notes'),
    pageCount: integer('page_count').notNull().default(0),
    isApproved: boolean('is_approved').notNull().default(false),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('course_documents_course_hash_uidx').on(t.courseId, t.fileHash),
    index('course_documents_status_idx').on(t.status),
  ]
);

export const lectures = pgTable(
  'lectures',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    documentId: integer('document_id').references(() => courseDocuments.id),
    lectureNumber: integer('lecture_number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    sourceOrigin: text('source_origin').notNull().default('starter_curriculum'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('lectures_course_idx').on(t.courseId)]
);

export const topics = pgTable(
  'topics',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    lectureId: integer('lecture_id').references(() => lectures.id),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    subtopic: text('subtopic').notNull().default('Core Concepts'),
    description: text('description').notNull().default(''),
    accentColor: text('accent_color').notNull().default('#7C5CFF'),
    illustrationKey: text('illustration_key').notNull().default('binary'),
    estimatedMinutes: integer('estimated_minutes').notNull().default(8),
    isNew: boolean('is_new').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('topics_course_slug_uidx').on(t.courseId, t.slug),
    index('topics_lecture_idx').on(t.lectureId),
  ]
);

export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    documentId: integer('document_id').references(() => courseDocuments.id),
    lectureId: integer('lecture_id').references(() => lectures.id),
    topicId: integer('topic_id').references(() => topics.id),
    subtopic: text('subtopic').notNull().default('General'),
    heading: text('heading').notNull(),
    content: text('content').notNull(),
    definitionsJson: jsonb('definitions_json').$type<Array<{ term: string; definition: string }>>().default([]),
    sourcePage: text('source_page').notNull().default('1'),
    needsReview: boolean('needs_review').notNull().default(false),
    reviewFlagReason: text('review_flag_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('knowledge_chunks_course_idx').on(t.courseId),
    index('knowledge_chunks_topic_idx').on(t.topicId),
  ]
);

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    topicId: integer('topic_id')
      .references(() => topics.id)
      .notNull(),
    subtopic: text('subtopic').notNull().default('Core Concepts'),
    lectureRef: text('lecture_ref').notNull().default('Lecture 1'),
    sourceDocument: text('source_document').notNull().default('CSC 103 Starter Curriculum'),
    sourcePage: text('source_page').notNull().default('p. 1'),
    questionText: text('question_text').notNull(),
    answerText: text('answer_text').notNull(),
    explanation: text('explanation').notNull().default(''),
    optionsJson: jsonb('options_json').$type<string[]>().default([]),
    correctOptionIndex: integer('correct_option_index').default(0),
    difficulty: text('difficulty').notNull().default('medium'),
    questionType: text('question_type').notNull().default('flashcard'),
    creationMethod: text('creation_method').notNull().default('curated'),
    approvalStatus: text('approval_status').notNull().default('approved'),
    similarityHash: text('similarity_hash').notNull(),
    duplicateNotes: text('duplicate_notes'),
    exposureCount: integer('exposure_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    attemptCount: integer('attempt_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('questions_course_status_idx').on(t.courseId, t.approvalStatus),
    index('questions_topic_idx').on(t.topicId),
    index('questions_similarity_idx').on(t.similarityHash),
  ]
);

export const gameRooms = pgTable(
  'game_rooms',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    hostUserId: integer('host_user_id').references(() => users.id),
    hostDisplayName: text('host_display_name').notNull(),
    name: text('name').notNull(),
    visibility: text('visibility').notNull().default('public'),
    topicIdsJson: jsonb('topic_ids_json').$type<number[]>().default([]),
    questionMode: text('question_mode').notNull().default('generate_as_we_go'),
    targetQuestionCount: integer('target_question_count'),
    maxParticipants: integer('max_participants').notNull().default(16),
    accessPinHash: text('access_pin_hash'),
    status: text('status').notNull().default('lobby'),
    stateJson: jsonb('state_json').$type<Record<string, unknown>>().default({}),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('game_rooms_visibility_status_idx').on(t.visibility, t.status),
  ]
);

export const gameParticipants = pgTable(
  'game_participants',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .references(() => gameRooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id),
    guestIdentityId: integer('guest_identity_id').references(() => guestIdentities.id),
    participantKey: text('participant_key').notNull(),
    displayName: text('display_name').notNull(),
    email: text('email').notNull(),
    seatOrder: integer('seat_order').notNull(),
    score: integer('score').notNull().default(0),
    correctAnswers: integer('correct_answers').notNull().default(0),
    wrongAttempts: integer('wrong_attempts').notNull().default(0),
    questionerPoints: integer('questioner_points').notNull().default(0),
    isReady: boolean('is_ready').notNull().default(true),
    isConnected: boolean('is_connected').notNull().default(true),
    isRemoved: boolean('is_removed').notNull().default(false),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('game_participants_room_email_uidx').on(t.roomId, t.email),
    index('game_participants_room_idx').on(t.roomId),
  ]
);

export const cbtSessions = pgTable(
  'cbt_sessions',
  {
    id: serial('id').primaryKey(),
    code: text('code').unique(),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    mode: text('mode').notNull().default('individual'),
    hostUserId: integer('host_user_id').references(() => users.id),
    hostDisplayName: text('host_display_name'),
    title: text('title').notNull(),
    topicIdsJson: jsonb('topic_ids_json').$type<number[]>().default([]),
    difficulty: text('difficulty').notNull().default('all'),
    questionCount: integer('question_count').notNull().default(10),
    durationMinutes: integer('duration_minutes').notNull().default(15),
    maxParticipants: integer('max_participants').notNull().default(50),
    accessPinHash: text('access_pin_hash'),
    questionIdsJson: jsonb('question_ids_json').$type<number[]>().default([]),
    status: text('status').notNull().default('active'),
    resultsReleased: boolean('results_released').notNull().default(false),
    startedAt: timestamp('started_at').defaultNow(),
    endedAt: timestamp('ended_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('cbt_sessions_mode_status_idx').on(t.mode, t.status)]
);

export const cbtSubmissions = pgTable(
  'cbt_submissions',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => cbtSessions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id),
    guestIdentityId: integer('guest_identity_id').references(() => guestIdentities.id),
    displayName: text('display_name').notNull(),
    email: text('email').notNull(),
    answersJson: jsonb('answers_json').$type<Record<string, number>>().default({}),
    score: integer('score').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    incorrectCount: integer('incorrect_count').notNull().default(0),
    unansweredCount: integer('unanswered_count').notNull().default(0),
    percentage: integer('percentage').notNull().default(0),
    topicBreakdownJson: jsonb('topic_breakdown_json')
      .$type<Array<{ topicId: number; topicTitle: string; correct: number; total: number }>>()
      .default([]),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    isSubmitted: boolean('is_submitted').notNull().default(false),
    submittedAt: timestamp('submitted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('cbt_submissions_session_email_uidx').on(t.sessionId, t.email),
    index('cbt_submissions_session_idx').on(t.sessionId),
  ]
);

export const flashcardCollections = pgTable(
  'flashcard_collections',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    cardIdsJson: jsonb('card_ids_json').$type<number[]>().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('flashcard_collections_user_idx').on(t.userId)]
);

export const userFlashcardProgress = pgTable(
  'user_flashcard_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('needs_revision'),
    saved: boolean('saved').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_flashcard_progress_uidx').on(t.userId, t.questionId)]
);

export const awards = pgTable(
  'awards',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    guestIdentityId: integer('guest_identity_id').references(() => guestIdentities.id),
    awardCode: text('award_code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    tier: text('tier').notNull().default('gold'),
    sourceType: text('source_type').notNull().default('game'),
    sourceId: text('source_id').notNull().default(''),
    earnedAt: timestamp('earned_at').defaultNow().notNull(),
  },
  (t) => [
    index('awards_user_idx').on(t.userId),
    index('awards_guest_idx').on(t.guestIdentityId),
  ]
);

export const aiGenerationLogs = pgTable(
  'ai_generation_logs',
  {
    id: serial('id').primaryKey(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    taskType: text('task_type').notNull(),
    status: text('status').notNull(),
    itemsGenerated: integer('items_generated').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_logs_created_idx').on(t.createdAt)]
);

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

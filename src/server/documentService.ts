import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { extractText } from 'unpdf';
import { db } from '../db/index.ts';
import { courseDocuments, knowledgeChunks, lectures, topics } from '../db/schema.ts';
import { organizeExtractedDocument } from './aiService.ts';

const PRIVATE_UPLOAD_DIR = path.resolve(process.cwd(), 'private_uploads');

async function ensurePrivateDir() {
  await fs.mkdir(PRIVATE_UPLOAD_DIR, { recursive: true });
}

export function resolveSafeStoragePath(fileName: string): string {
  const safeBase = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(PRIVATE_UPLOAD_DIR, safeBase);
  if (!resolved.startsWith(PRIVATE_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid file storage path');
  }
  return resolved;
}

export async function saveUploadedCourseDocument(params: {
  courseId: number;
  title: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
  uploadedByUserId: number;
}) {
  await ensurePrivateDir();
  const fileHash = crypto.createHash('sha256').update(params.buffer).digest('hex');

  // Identify duplicate documents and avoid processing identical material repeatedly
  const duplicate = await db
    .select()
    .from(courseDocuments)
    .where(and(eq(courseDocuments.courseId, params.courseId), eq(courseDocuments.fileHash, fileHash)))
    .limit(1);

  if (duplicate.length > 0) {
    return {
      duplicate: true,
      document: duplicate[0],
    };
  }

  const storedFileName = `${Date.now()}_${fileHash.slice(0, 10)}_${path.basename(params.originalName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const fullPath = resolveSafeStoragePath(storedFileName);
  await fs.writeFile(fullPath, params.buffer);

  const [doc] = await db
    .insert(courseDocuments)
    .values({
      courseId: params.courseId,
      title: params.title.trim() || params.originalName,
      fileName: params.originalName,
      fileHash,
      storagePath: storedFileName,
      mimeType: params.mimeType,
      fileSize: params.buffer.length,
      status: 'uploaded',
      uploadedByUserId: params.uploadedByUserId,
    })
    .returning();

  return { duplicate: false, document: doc };
}

function heuristicChunkText(rawText: string, docTitle: string) {
  const paragraphs = rawText
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 40);

  const chunks: Array<{
    topicTitle: string;
    subtopic: string;
    heading: string;
    content: string;
    sourcePage: string;
    definitions: Array<{ term: string; definition: string }>;
    needsReview: boolean;
    reviewFlagReason?: string;
  }> = [];

  for (let i = 0; i < Math.min(paragraphs.length, 15); i++) {
    const content = paragraphs[i];
    const firstSentence = content.split(/[.!?]/)[0]?.slice(0, 72) || `Section ${i + 1}`;
    chunks.push({
      topicTitle: docTitle.slice(0, 48),
      subtopic: `Section ${i + 1}`,
      heading: firstSentence,
      content,
      sourcePage: `p. ${i + 1}`,
      definitions: [],
      needsReview: true,
      reviewFlagReason: 'Extracted via fallback text splitter without AI structuring — verify headings and diagrams.',
    });
  }

  return chunks;
}

export async function processCourseDocument(documentId: number, courseCode = 'CSC 103') {
  const rows = await db.select().from(courseDocuments).where(eq(courseDocuments.id, documentId)).limit(1);
  const doc = rows[0];
  if (!doc) throw new Error('Document not found.');
  if (!doc.storagePath) throw new Error('Original file is no longer stored on disk.');

  await db
    .update(courseDocuments)
    .set({ status: 'processing', updatedAt: new Date() })
    .where(eq(courseDocuments.id, documentId));

  try {
    const fullPath = resolveSafeStoragePath(doc.storagePath);
    const fileBuf = await fs.readFile(fullPath);

    let rawText = '';
    let pageCount = 1;

    if (doc.mimeType === 'application/pdf' || doc.fileName.toLowerCase().endsWith('.pdf')) {
      const extracted = await extractText(new Uint8Array(fileBuf), { mergePages: false });
      pageCount = extracted.totalPages || 1;
      rawText = Array.isArray(extracted.text)
        ? extracted.text.map((pageTxt, idx) => `--- Page ${idx + 1} ---\n${pageTxt}`).join('\n\n')
        : String(extracted.text ?? '');
    } else {
      rawText = fileBuf.toString('utf8');
    }

    const trimmedText = rawText.trim();
    const lowTextWarning = trimmedText.length < 120;

    let structuredChunks: Array<{
      topicTitle: string;
      subtopic: string;
      heading: string;
      content: string;
      sourcePage: string;
      definitions: Array<{ term: string; definition: string }>;
      needsReview: boolean;
      reviewFlagReason?: string;
    }> = [];
    let lectureTitle = doc.title;
    let flagNotes = lowTextWarning
      ? 'Very little selectable text detected — PDF may contain scanned images, diagrams, or tables requiring admin review.'
      : '';
    let needsReviewOverall = lowTextWarning;

    try {
      const pdfBase64 =
        fileBuf.length <= 4 * 1024 * 1024 && doc.mimeType === 'application/pdf'
          ? fileBuf.toString('base64')
          : undefined;
      const aiRes = await organizeExtractedDocument({
        courseCode,
        fileName: doc.fileName,
        rawText: trimmedText || 'No selectable text extracted; inspect attached PDF pages.',
        pdfBase64,
      });
      lectureTitle = aiRes.structure.lectureTitle || doc.title;
      structuredChunks = aiRes.structure.chunks ?? [];
      if (aiRes.structure.hasUnclearDiagramsOrTables) {
        needsReviewOverall = true;
        flagNotes = [flagNotes, aiRes.structure.flagNotes].filter(Boolean).join(' ');
      }
    } catch (aiErr) {
      console.error('AI document structuring failed, falling back to text chunking:', aiErr);
      if (trimmedText.length < 40) {
        await db
          .update(courseDocuments)
          .set({
            status: 'failed',
            pageCount,
            extractedText: trimmedText,
            extractionNotes:
              'Could not extract sufficient text from this PDF and AI multimodal structuring was unavailable. Please retry or check the PDF.',
            updatedAt: new Date(),
          })
          .where(eq(courseDocuments.id, documentId));
        throw new Error('Extraction failed: document had too little readable text and AI provider was unavailable.');
      }
      structuredChunks = heuristicChunkText(trimmedText, doc.title);
      needsReviewOverall = true;
      flagNotes = [
        flagNotes,
        'Structured using local text chunking because AI structuring was unavailable. Please review chunks.',
      ]
        .filter(Boolean)
        .join(' ');
    }

    // Clear previous chunks for this document if reprocessing
    await db.delete(knowledgeChunks).where(eq(knowledgeChunks.documentId, doc.id));

    const existingLectures = await db.select().from(lectures).where(eq(lectures.courseId, doc.courseId));
    const [lec] = await db
      .insert(lectures)
      .values({
        courseId: doc.courseId,
        documentId: doc.id,
        lectureNumber: existingLectures.length + 1,
        title: lectureTitle,
        description: `Extracted from ${doc.fileName}`,
        sourceOrigin: 'uploaded_pdf',
      })
      .returning();

    const accents = ['#7C5CFF', '#FF7A45', '#38BDF8', '#FACC15', '#A855F7', '#FB923C'];
    const illustrations = ['binary', 'logic', 'algorithm', 'cpu', 'os', 'network'];

    let insertedChunks = 0;
    for (let i = 0; i < structuredChunks.length; i++) {
      const ch = structuredChunks[i];
      const slug =
        ch.topicTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 48) || `topic-${doc.id}-${i}`;

      const [topicRow] = await db
        .insert(topics)
        .values({
          courseId: doc.courseId,
          lectureId: lec.id,
          slug,
          title: ch.topicTitle.slice(0, 60),
          subtopic: ch.subtopic.slice(0, 60),
          description: ch.heading,
          accentColor: accents[i % accents.length],
          illustrationKey: illustrations[i % illustrations.length],
          estimatedMinutes: 7,
          isNew: true,
        })
        .onConflictDoUpdate({
          target: [topics.courseId, topics.slug],
          set: { lectureId: lec.id, isNew: true },
        })
        .returning();

      await db.insert(knowledgeChunks).values({
        courseId: doc.courseId,
        documentId: doc.id,
        lectureId: lec.id,
        topicId: topicRow.id,
        subtopic: ch.subtopic,
        heading: ch.heading,
        content: ch.content,
        definitionsJson: ch.definitions ?? [],
        sourcePage: ch.sourcePage || '1',
        needsReview: Boolean(ch.needsReview),
        reviewFlagReason: ch.reviewFlagReason ?? null,
      });
      insertedChunks += 1;
    }

    const finalStatus = needsReviewOverall ? 'needs_review' : 'extracted';
    const [updated] = await db
      .update(courseDocuments)
      .set({
        status: finalStatus,
        pageCount,
        extractedText: trimmedText.slice(0, 100000),
        extractionNotes: flagNotes || 'Extraction completed cleanly.',
        updatedAt: new Date(),
      })
      .where(eq(courseDocuments.id, doc.id))
      .returning();

    return { document: updated, chunksCreated: insertedChunks };
  } catch (error) {
    await db
      .update(courseDocuments)
      .set({
        status: 'failed',
        extractionNotes: error instanceof Error ? error.message : 'Extraction failed.',
        updatedAt: new Date(),
      })
      .where(eq(courseDocuments.id, documentId));
    throw error;
  }
}

export async function deleteCourseDocumentOriginal(documentId: number) {
  const rows = await db.select().from(courseDocuments).where(eq(courseDocuments.id, documentId)).limit(1);
  const doc = rows[0];
  if (!doc) throw new Error('Document not found.');

  if (doc.storagePath) {
    try {
      const fullPath = resolveSafeStoragePath(doc.storagePath);
      await fs.unlink(fullPath);
    } catch {
      // File may already be removed
    }
  }

  await db
    .update(courseDocuments)
    .set({ storagePath: null, updatedAt: new Date() })
    .where(eq(courseDocuments.id, documentId));
}

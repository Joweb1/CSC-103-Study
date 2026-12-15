import { GoogleGenAI } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { aiGenerationLogs, platformSettings } from '../db/schema.ts';

export type AiProviderId = 'gemini' | 'openrouter' | 'groq';

export interface AiProviderConfig {
  priority: AiProviderId[];
  models: Record<AiProviderId, string>;
  maxBatchSize: number;
  dailyGenerationLimit: number;
}

export interface GeneratedQuestionCandidate {
  questionText: string;
  answerText: string;
  explanation: string;
  options: string[];
  correctOptionIndex: number;
  difficulty: 'easy' | 'medium' | 'hard';
  questionType: 'flashcard' | 'short_answer' | 'mcq' | 'definition' | 'application' | 'scenario' | 'conceptual';
  subtopic: string;
  sourcePage: string;
  needsReview: boolean;
  reviewReason?: string;
}

export interface ExtractedDocumentStructure {
  lectureTitle: string;
  summary: string;
  hasUnclearDiagramsOrTables: boolean;
  flagNotes: string;
  chunks: Array<{
    topicTitle: string;
    subtopic: string;
    heading: string;
    content: string;
    sourcePage: string;
    definitions: Array<{ term: string; definition: string }>;
    needsReview: boolean;
    reviewFlagReason?: string;
  }>;
}

const DEFAULT_CONFIG: AiProviderConfig = {
  priority: ['gemini', 'openrouter', 'groq'],
  models: {
    gemini: 'gemini-4-hydrogen',
    openrouter: 'google/gemini-2.5-flash',
    groq: 'llama-3.3-70b-versatile',
  },
  maxBatchSize: 20,
  dailyGenerationLimit: 500,
};

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function getAiProviderConfig(): Promise<AiProviderConfig> {
  try {
    const rows = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'ai_providers'))
      .limit(1);
    if (rows[0]?.valueJson) {
      const val = rows[0].valueJson as Partial<AiProviderConfig>;
      return {
        priority: Array.isArray(val.priority) && val.priority.length > 0 ? val.priority : DEFAULT_CONFIG.priority,
        models: { ...DEFAULT_CONFIG.models, ...(val.models ?? {}) },
        maxBatchSize: typeof val.maxBatchSize === 'number' ? val.maxBatchSize : DEFAULT_CONFIG.maxBatchSize,
        dailyGenerationLimit:
          typeof val.dailyGenerationLimit === 'number' ? val.dailyGenerationLimit : DEFAULT_CONFIG.dailyGenerationLimit,
      };
    }
  } catch (err) {
    console.error('Failed loading AI config:', err);
  }
  return DEFAULT_CONFIG;
}

export function getProviderAvailability() {
  const geminiKey = process.env['GEMINI_API_KEY'];
  const openrouterKey = process.env['OPENROUTER_API_KEY'];
  const groqKey = process.env['GROQ_API_KEY'];
  return {
    gemini: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    openrouter: Boolean(openrouterKey && openrouterKey.trim().length > 8),
    groq: Boolean(groqKey && groqKey.trim().length > 8),
  };
}

async function logAiEvent(params: {
  provider: string;
  model: string;
  taskType: string;
  status: 'success' | 'failed';
  itemsGenerated?: number;
  errorMessage?: string;
}) {
  try {
    await db.insert(aiGenerationLogs).values({
      provider: params.provider,
      model: params.model,
      taskType: params.taskType,
      status: params.status,
      itemsGenerated: params.itemsGenerated ?? 0,
      errorMessage: params.errorMessage ?? null,
    });
  } catch (err) {
    console.error('Failed writing AI log:', err);
  }
}

async function callOpenAiCompatibleJson(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  const res = await fetch(params.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty completion payload');
  return text;
}

async function invokeStructuredJson<T>(params: {
  taskType: string;
  systemInstruction: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  pdfAttachmentBase64?: string;
}): Promise<{ data: T; provider: AiProviderId; model: string }> {
  const config = await getAiProviderConfig();
  const availability = getProviderAvailability();
  const errors: string[] = [];

  for (const provider of config.priority) {
    if (!availability[provider]) {
      errors.push(`${provider}: not configured`);
      continue;
    }

    const model = config.models[provider] || DEFAULT_CONFIG.models[provider];
    try {
      if (provider === 'gemini') {
        const ai = getGeminiClient();
        if (!ai) throw new Error('Gemini client unavailable');

        const input: string | Array<Record<string, unknown>> = params.pdfAttachmentBase64
          ? [
              {
                type: 'document',
                mime_type: 'application/pdf',
                data: params.pdfAttachmentBase64,
              },
              {
                type: 'text',
                text: params.prompt,
              },
            ]
          : params.prompt;

        const interaction = await ai.interactions.create({
          model,
          input: input as never,
          system_instruction: params.systemInstruction,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.jsonSchema,
          },
          store: false,
        });

        const raw = interaction.output_text?.trim();
        if (!raw) throw new Error('Empty response from Gemini');
        const parsed = JSON.parse(raw) as T;
        await logAiEvent({ provider, model, taskType: params.taskType, status: 'success', itemsGenerated: 1 });
        return { data: parsed, provider, model };
      }

      if (provider === 'openrouter') {
        const apiKey = process.env['OPENROUTER_API_KEY']!;
        const raw = await callOpenAiCompatibleJson({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey,
          model,
          systemPrompt: params.systemInstruction,
          userPrompt: `${params.prompt}\nReturn ONLY valid JSON matching the requested schema.`,
        });
        const parsed = JSON.parse(raw) as T;
        await logAiEvent({ provider, model, taskType: params.taskType, status: 'success', itemsGenerated: 1 });
        return { data: parsed, provider, model };
      }

      if (provider === 'groq') {
        const apiKey = process.env['GROQ_API_KEY']!;
        const raw = await callOpenAiCompatibleJson({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey,
          model,
          systemPrompt: params.systemInstruction,
          userPrompt: `${params.prompt}\nReturn ONLY valid JSON matching the requested schema.`,
        });
        const parsed = JSON.parse(raw) as T;
        await logAiEvent({ provider, model, taskType: params.taskType, status: 'success', itemsGenerated: 1 });
        return { data: parsed, provider, model };
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(`${provider} (${model}): ${msg}`);
      await logAiEvent({
        provider,
        model,
        taskType: params.taskType,
        status: 'failed',
        errorMessage: msg.slice(0, 400),
      });
    }
  }

  throw new Error(`All configured AI providers failed: ${errors.join(' | ')}`);
}

export async function testProviderConnection(provider: AiProviderId): Promise<{
  ok: boolean;
  provider: AiProviderId;
  model: string;
  latencyMs: number;
  message: string;
}> {
  const config = await getAiProviderConfig();
  const model = config.models[provider] || DEFAULT_CONFIG.models[provider];
  const start = Date.now();
  const availability = getProviderAvailability();
  if (!availability[provider]) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: 0,
      message: `Environment secret for ${provider.toUpperCase()} is not configured on the server.`,
    };
  }

  try {
    if (provider === 'gemini') {
      const ai = getGeminiClient();
      if (!ai) throw new Error('Gemini key missing');
      const interaction = await ai.interactions.create({
        model,
        input: 'Reply with the single word READY.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      return {
        ok: Boolean(interaction.output_text),
        provider,
        model,
        latencyMs: Date.now() - start,
        message: 'Connected successfully via Gemini Interactions API.',
      };
    }

    const endpoint =
      provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.groq.com/openai/v1/chat/completions';
    const apiKey =
      provider === 'openrouter' ? process.env['OPENROUTER_API_KEY']! : process.env['GROQ_API_KEY']!;

    await callOpenAiCompatibleJson({
      endpoint,
      apiKey,
      model,
      systemPrompt: 'Return JSON {"status":"ok"}',
      userPrompt: 'Ping',
    });

    return {
      ok: true,
      provider,
      model,
      latencyMs: Date.now() - start,
      message: `Connected successfully to ${provider}.`,
    };
  } catch (error) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: Date.now() - start,
      message: error instanceof Error ? error.message : 'Connection failed.',
    };
  }
}

export async function generateGroundedQuestionsBatch(params: {
  courseCode: string;
  topicTitle: string;
  lectureRef: string;
  sourceDocument: string;
  knowledgeContext: string;
  existingQuestionSamples: string[];
  count: number;
  targetUsage: 'game' | 'cbt' | 'flashcard';
}): Promise<{ items: GeneratedQuestionCandidate[]; provider: AiProviderId; model: string }> {
  const safeCount = Math.min(Math.max(params.count, 1), 20);

  const systemInstruction = [
    `You are an academic assessment author for ${params.courseCode}.`,
    `Generate EXACTLY ${safeCount} high-quality, unambiguous study questions strictly grounded in the provided course knowledge chunks.`,
    `RULES:`,
    `1. NEVER invent facts, formulas, or claims absent from the source material.`,
    `2. Preserve the lecturer's exact terminology.`,
    `3. Every question MUST include a concise verbal answer (answerText), a short clear explanation, AND 4 distinct plausible multiple-choice options with exactly 1 correct option index (0-3).`,
    `4. Do NOT duplicate or paraphrase the existing questions list.`,
    `5. If any source excerpt is ambiguous or incomplete, set needsReview: true and explain in reviewReason.`,
  ].join('\n');

  const prompt = [
    `Course: ${params.courseCode}`,
    `Topic: ${params.topicTitle}`,
    `Lecture Reference: ${params.lectureRef}`,
    `Target Format: ${params.targetUsage}`,
    ``,
    `AUTHORITATIVE KNOWLEDGE CHUNKS:`,
    params.knowledgeContext.slice(0, 12000),
    ``,
    `EXISTING QUESTIONS TO AVOID DUPLICATING:`,
    params.existingQuestionSamples.slice(0, 25).join('\n- '),
  ].join('\n');

  const schema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            questionText: { type: 'string' },
            answerText: { type: 'string' },
            explanation: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctOptionIndex: { type: 'integer' },
            difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
            questionType: {
              type: 'string',
              enum: ['flashcard', 'short_answer', 'mcq', 'definition', 'application', 'scenario', 'conceptual'],
            },
            subtopic: { type: 'string' },
            sourcePage: { type: 'string' },
            needsReview: { type: 'boolean' },
            reviewReason: { type: 'string' },
          },
          required: [
            'questionText',
            'answerText',
            'explanation',
            'options',
            'correctOptionIndex',
            'difficulty',
            'questionType',
            'subtopic',
            'sourcePage',
            'needsReview',
          ],
        },
      },
    },
    required: ['questions'],
  };

  const result = await invokeStructuredJson<{ questions: GeneratedQuestionCandidate[] }>({
    taskType: `generate_${params.targetUsage}_batch`,
    systemInstruction,
    prompt,
    jsonSchema: schema,
  });

  const valid = (result.data.questions ?? []).filter((q) => {
    if (!q.questionText?.trim() || !q.answerText?.trim()) return false;
    if (!Array.isArray(q.options) || q.options.length !== 4) return false;
    if (q.correctOptionIndex < 0 || q.correctOptionIndex > 3) return false;
    const uniqueOpts = new Set(q.options.map((o) => o.trim().toLowerCase()));
    return uniqueOpts.size === 4;
  });

  return {
    items: valid,
    provider: result.provider,
    model: result.model,
  };
}

export async function organizeExtractedDocument(params: {
  courseCode: string;
  fileName: string;
  rawText: string;
  pdfBase64?: string;
}): Promise<{ structure: ExtractedDocumentStructure; provider: AiProviderId; model: string }> {
  const systemInstruction = [
    `You are an academic curriculum structurer for ${params.courseCode}.`,
    `Organize the uploaded course material into structured lecture knowledge chunks preserving exact lecturer terminology.`,
    `Flag any diagrams, equations, scanned images, or tables that cannot be interpreted reliably with needsReview: true and clear notes.`,
    `Do NOT invent concepts not present in the uploaded material.`,
  ].join('\n');

  const prompt = [
    `Document Filename: ${params.fileName}`,
    `Extracted Raw Text (may be partial if scanned):`,
    params.rawText.slice(0, 18000),
  ].join('\n\n');

  const schema = {
    type: 'object',
    properties: {
      lectureTitle: { type: 'string' },
      summary: { type: 'string' },
      hasUnclearDiagramsOrTables: { type: 'boolean' },
      flagNotes: { type: 'string' },
      chunks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            topicTitle: { type: 'string' },
            subtopic: { type: 'string' },
            heading: { type: 'string' },
            content: { type: 'string' },
            sourcePage: { type: 'string' },
            definitions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  term: { type: 'string' },
                  definition: { type: 'string' },
                },
                required: ['term', 'definition'],
              },
            },
            needsReview: { type: 'boolean' },
            reviewFlagReason: { type: 'string' },
          },
          required: ['topicTitle', 'subtopic', 'heading', 'content', 'sourcePage', 'definitions', 'needsReview'],
        },
      },
    },
    required: ['lectureTitle', 'summary', 'hasUnclearDiagramsOrTables', 'flagNotes', 'chunks'],
  };

  const result = await invokeStructuredJson<ExtractedDocumentStructure>({
    taskType: 'document_extraction',
    systemInstruction,
    prompt,
    jsonSchema: schema,
    pdfAttachmentBase64: params.pdfBase64,
  });

  return {
    structure: result.data,
    provider: result.provider,
    model: result.model,
  };
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  Cpu,
  Database,
  FileText,
  Gamepad2,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { formatRelativeLastSeen } from '../lib/flashcardFormat';
import type { AuthState, CourseTopic, PublicRoomSummary } from '../types';

interface AdminViewProps {
  isOnline: boolean;
  authState: AuthState;
  topics: CourseTopic[];
  onRefreshCourses: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

type AdminTab = 'overview' | 'users' | 'documents' | 'knowledge' | 'questions' | 'rooms' | 'settings';

interface AdminRegisteredUserRow {
  id: number;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  currentPoints: number;
  gamePoints: number;
  cbtPoints: number;
  mostUsedFeature: 'Flashcard Game' | 'CBT Practice' | 'Study Deck' | 'New Member';
  gamesPlayed: number;
  cbtCompleted: number;
  cardsStudied: number;
  lastSeenAt: string | null;
  isActive: boolean;
  createdAt: string;
}

interface AdminUsersResponse {
  summary: {
    totalUsers: number;
    activeNow: number;
    totalPoints: number;
  };
  users: AdminRegisteredUserRow[];
}

interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    totalGuests: number;
    totalRooms: number;
    activeRooms: number;
    totalCbt: number;
    totalQuestions: number;
    approvedQuestions: number;
    pendingQuestions: number;
    processedDocs: number;
  };
  recentAiLogs: Array<{
    id: number;
    provider: string;
    model: string;
    operation: string;
    status: string;
    itemCount: number;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

interface CourseDocRow {
  id: number;
  title: string;
  originalFilename: string;
  fileSizeBytes: number;
  pageCount: number | null;
  status: string;
  isApproved: boolean;
  hasDiagramsOrTables: boolean;
  reviewNotes: string | null;
  extractedText: string | null;
  createdAt: string;
}

interface KnowledgeChunkRow {
  id: number;
  topicId: number;
  heading: string;
  content: string;
  sourcePage: string;
  needsReview: boolean;
}

interface AdminQuestionRow {
  id: number;
  topicId: number;
  subtopic: string;
  lectureRef: string;
  difficulty: string;
  approvalStatus: string;
  questionText: string;
  answerText: string;
  explanation: string;
  optionsJson: string[];
  correctOptionIndex: number;
  sourceType: string;
}

interface AdminSettingsData {
  aiConfig: {
    priority: Array<'gemini' | 'openrouter' | 'groq'>;
    models: Record<string, string>;
    maxBatchSize: number;
    dailyGenerationLimit: number;
  };
  providerAvailability: Record<'gemini' | 'openrouter' | 'groq', boolean>;
  platformLimits: {
    maxRoomParticipants: number;
    maxGroupCbtParticipants: number;
    defaultFixedQuestionCount: number;
    defaultCbtDurationMinutes: number;
  };
  superAdminConfigured: boolean;
}

export const AdminView: React.FC<AdminViewProps> = ({
  isOnline,
  authState,
  topics,
  onRefreshCourses,
  onNotify,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [usersData, setUsersData] = useState<AdminUsersResponse | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [onlyActiveUsers, setOnlyActiveUsers] = useState(false);
  const [documents, setDocuments] = useState<CourseDocRow[]>([]);
  const [chunks, setChunks] = useState<KnowledgeChunkRow[]>([]);
  const [questions, setQuestions] = useState<AdminQuestionRow[]>([]);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [settings, setSettings] = useState<AdminSettingsData | null>(null);
  const [loading, setLoading] = useState(false);

  // Document upload & inspection
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [processingDocId, setProcessingDocId] = useState<number | null>(null);
  const [inspectDocId, setInspectDocId] = useState<number | null>(null);

  // Knowledge editing
  const [editingChunkId, setEditingChunkId] = useState<number | null>(null);
  const [editChunkHeading, setEditChunkHeading] = useState('');
  const [editChunkContent, setEditChunkContent] = useState('');

  // Question filters & batch generation
  const [qStatusFilter, setQStatusFilter] = useState('all');
  const [qTopicFilter, setQTopicFilter] = useState<string>('all');
  const [qDiffFilter, setQDiffFilter] = useState('all');
  const [genTopicId, setGenTopicId] = useState<number>(topics[0]?.id ?? 0);
  const [genCount, setGenCount] = useState(10);
  const [genUsage, setGenUsage] = useState<'game' | 'cbt' | 'flashcard'>('game');
  const [generatingBatch, setGeneratingBatch] = useState(false);

  // Settings testing
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadTabData = useCallback(async () => {
    if (!authState.isSuperAdmin || !isOnline) return;
    setLoading(true);
    try {
      if (tab === 'overview') {
        const res = await apiFetch('/api/admin/overview');
        if (res.ok) setOverview(await res.json());
      } else if (tab === 'users') {
        const res = await apiFetch('/api/admin/users');
        if (res.ok) setUsersData(await res.json());
      } else if (tab === 'documents') {
        const res = await apiFetch('/api/admin/documents');
        if (res.ok) setDocuments((await res.json()).documents ?? []);
      } else if (tab === 'knowledge') {
        const res = await apiFetch('/api/admin/knowledge');
        if (res.ok) setChunks((await res.json()).chunks ?? []);
      } else if (tab === 'questions') {
        const params = new URLSearchParams();
        if (qStatusFilter !== 'all') params.set('status', qStatusFilter);
        if (qTopicFilter !== 'all') params.set('topicId', qTopicFilter);
        if (qDiffFilter !== 'all') params.set('difficulty', qDiffFilter);
        const res = await apiFetch(`/api/admin/questions?${params.toString()}`);
        if (res.ok) setQuestions((await res.json()).questions ?? []);
      } else if (tab === 'rooms') {
        const res = await apiFetch('/api/admin/rooms');
        if (res.ok) setRooms((await res.json()).rooms ?? []);
      } else if (tab === 'settings') {
        const res = await apiFetch('/api/admin/settings');
        if (res.ok) setSettings(await res.json());
      }
    } catch {
      onNotify('Failed to load admin data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [authState.isSuperAdmin, isOnline, tab, qStatusFilter, qTopicFilter, qDiffFilter, onNotify]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  // Strict server-side Super-Admin guard on UI side as well
  if (!authState.isSuperAdmin) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-red-500/30 p-7 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="font-display font-bold text-xl text-[#14141F] dark:text-white">
            Super-Admin Access Required
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
            This dashboard is strictly protected on the server by verified Google authentication matching the{' '}
            <code className="font-mono-num text-xs bg-black/6 dark:bg-white/10 px-1.5 py-0.5 rounded">
              SUPER_ADMIN_EMAIL
            </code>{' '}
            environment variable. Regular student accounts cannot self-promote or access admin endpoints.
          </p>
        </div>
      </div>
    );
  }

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      onNotify('Choose a PDF or TXT course document first.', 'error');
      return;
    }
    setUploadingDoc(true);
    try {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('title', uploadTitle.trim() || uploadFile.name);
      const res = await apiFetch('/api/admin/documents/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Document upload failed.', 'error');
        return;
      }
      if (data.duplicate) {
        onNotify('Duplicate file detected by SHA-256 hash—existing record reused.', 'info');
      } else {
        onNotify('Course material uploaded to private storage. Click Process to extract knowledge.', 'success');
      }
      setUploadTitle('');
      setUploadFile(null);
      loadTabData();
    } catch {
      onNotify('Upload failed.', 'error');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleProcessDoc = async (docId: number) => {
    setProcessingDocId(docId);
    try {
      const res = await apiFetch(`/api/admin/documents/${docId}/process`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Extraction failed.', 'error');
        return;
      }
      onNotify(
        `Extracted ${data.chunksCreated ?? 0} knowledge chunk(s)${data.needsReview ? ' (flagged for diagram/table review)' : ''}.`,
        'success'
      );
      loadTabData();
      onRefreshCourses();
    } catch {
      onNotify('Extraction request failed.', 'error');
    } finally {
      setProcessingDocId(null);
    }
  };

  const handleApproveDoc = async (docId: number) => {
    const res = await apiFetch(`/api/admin/documents/${docId}/approve`, { method: 'POST' });
    if (res.ok) {
      onNotify('Course document approved for study bank.', 'success');
      loadTabData();
    }
  };

  const handleDeleteDocOriginal = async (docId: number) => {
    const res = await apiFetch(`/api/admin/documents/${docId}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('Original PDF removed from private storage while retaining extracted knowledge.', 'info');
      loadTabData();
    }
  };

  const handleSaveChunk = async (chunkId: number) => {
    const res = await apiFetch(`/api/admin/knowledge/${chunkId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        heading: editChunkHeading,
        content: editChunkContent,
        needsReview: false,
      }),
    });
    if (res.ok) {
      onNotify('Knowledge chunk saved and marked reviewed.', 'success');
      setEditingChunkId(null);
      loadTabData();
    } else {
      onNotify('Failed to save knowledge chunk.', 'error');
    }
  };

  const handleQuestionModeration = async (id: number, approvalStatus: 'approved' | 'rejected') => {
    const res = await apiFetch(`/api/admin/questions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalStatus }),
    });
    if (res.ok) {
      onNotify(`Question ${approvalStatus}.`, 'success');
      loadTabData();
      onRefreshCourses();
    }
  };

  const handleDeleteQuestion = async (id: number) => {
    const res = await apiFetch(`/api/admin/questions/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('Question deleted.', 'info');
      loadTabData();
      onRefreshCourses();
    }
  };

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingBatch(true);
    try {
      const res = await apiFetch('/api/admin/questions/generate-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicId: genTopicId || undefined,
          count: genCount,
          targetUsage: genUsage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Batch generation failed.', 'error');
        return;
      }
      onNotify(
        `Generated ${data.inserted?.length ?? 0} new question(s) via ${data.provider} (${data.model}) into Pending Review.`,
        'success'
      );
      setQStatusFilter('pending_review');
      loadTabData();
    } catch {
      onNotify('Batch generation request failed.', 'error');
    } finally {
      setGeneratingBatch(false);
    }
  };

  const handleRoomAdminAction = async (code: string, action: 'pause' | 'resume' | 'end') => {
    const res = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      onNotify(`Game ${code} updated (${action}).`, 'success');
      loadTabData();
    } else {
      const d = await res.json().catch(() => ({}));
      onNotify(d.error || 'Game action failed.', 'error');
    }
  };

  const handleTestProvider = async (provider: 'gemini' | 'openrouter' | 'groq') => {
    setTestingProvider(provider);
    try {
      const res = await apiFetch('/api/admin/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (data.ok) {
        onNotify(`${provider.toUpperCase()} connected (${data.model}) in ${data.latencyMs}ms.`, 'success');
      } else {
        onNotify(`${provider.toUpperCase()} test failed: ${data.error || 'Not configured'}`, 'error');
      }
    } finally {
      setTestingProvider(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiConfig: settings.aiConfig,
          platformLimits: settings.platformLimits,
        }),
      });
      if (res.ok) {
        onNotify('Platform and AI provider settings saved.', 'success');
      } else {
        const d = await res.json();
        onNotify(d.error || 'Failed to save settings.', 'error');
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const topicTitleById = new Map(topics.map((t) => [t.id, t.title]));

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
    { id: 'documents', label: 'Course PDFs', icon: <FileText className="w-4 h-4" /> },
    { id: 'knowledge', label: 'Knowledge Base', icon: <Database className="w-4 h-4" /> },
    { id: 'questions', label: 'Questions', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'rooms', label: 'Live Games', icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'settings', label: 'AI & Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const filteredUsers = (usersData?.users ?? []).filter((u) => {
    if (onlyActiveUsers && !u.isActive) return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.mostUsedFeature.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#FF7A45]">Protected Super-Admin Console</p>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#14141F] dark:text-white">
            CSC 103 Curriculum & Operations
          </h1>
        </div>
        <button
          type="button"
          onClick={loadTabData}
          disabled={loading}
          className="min-h-[40px] px-3.5 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Admin Sub-Navigation */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              tab === t.id
                ? 'bg-[#7C5CFF] text-white'
                : 'bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 text-zinc-600 dark:text-zinc-300 hover:border-[#7C5CFF]/50'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Registered Students', value: overview.metrics.totalUsers, onClick: () => setTab('users') },
              { label: 'Guest Identities', value: overview.metrics.totalGuests },
              { label: 'Active / Total Games', value: `${overview.metrics.activeRooms}/${overview.metrics.totalRooms}` },
              { label: 'Approved / Pending Qs', value: `${overview.metrics.approvedQuestions}/${overview.metrics.pendingQuestions}` },
              { label: 'CBT Sessions', value: overview.metrics.totalCbt },
            ].map((m) => (
              <div
                key={m.label}
                onClick={m.onClick}
                className={`rounded-2xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4 ${
                  m.onClick ? 'cursor-pointer hover:border-[#7C5CFF]/60 transition-colors' : ''
                }`}
              >
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{m.label}</p>
                <p className="font-mono-num text-2xl font-extrabold text-[#14141F] dark:text-white mt-1">
                  {m.value}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5">
            <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white mb-3">
              Recent AI Generation Logs
            </h2>
            {overview.recentAiLogs.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">No AI generation requests logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/8 dark:border-white/8 text-zinc-500">
                      <th className="py-2 pr-3">Provider</th>
                      <th className="py-2 pr-3">Model</th>
                      <th className="py-2 pr-3">Operation</th>
                      <th className="py-2 pr-3">Items</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5 dark:divide-white/6">
                    {overview.recentAiLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 font-semibold uppercase">{log.provider}</td>
                        <td className="py-2.5 pr-3 font-mono-num">{log.model}</td>
                        <td className="py-2.5 pr-3">{log.operation}</td>
                        <td className="py-2.5 pr-3 font-mono-num">{log.itemCount}</td>
                        <td className={`py-2.5 font-semibold ${log.status === 'success' ? 'text-[#22C55E]' : 'text-red-500'}`}>
                          {log.status}
                          {log.errorMessage ? ` — ${log.errorMessage.slice(0, 80)}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: COURSE DOCUMENTS */}
      {tab === 'documents' && (
        <div className="space-y-6">
          <form
            onSubmit={handleUploadDocument}
            className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Upload className="w-5 h-5 text-[#7C5CFF]" />
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                Upload CSC 103 Lecturer PDF / Handout
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Uploaded files are stored privately outside the public web root, deduplicated by SHA-256 hash, and extracted into structured knowledge chunks with diagram/table review flags.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Document title (e.g. CSC 103 Lecture 4 — Number Systems)"
                className="min-h-[44px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3.5 text-sm text-[#14141F] dark:text-white"
              />
              <input
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="min-h-[44px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 py-2 text-xs text-zinc-600 dark:text-zinc-300"
              />
            </div>
            <button
              type="submit"
              disabled={uploadingDoc || !uploadFile}
              className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {uploadingDoc ? 'Uploading...' : 'Upload Material'}
            </button>
          </form>

          <div className="space-y-3">
            {documents.length === 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 text-sm text-zinc-500 dark:text-zinc-400">
                No lecturer PDFs uploaded yet. Starter CSC 103 curriculum is currently active until you upload official materials.
              </div>
            ) : (
              documents.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                          {doc.title}
                        </h3>
                        {doc.isApproved && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#22C55E]/15 text-[#16A34A] dark:text-[#4ADE80] text-[11px] font-semibold">
                            <Check className="w-3 h-3" /> Approved
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {doc.originalFilename}
                        {doc.pageCount ? ` · ${doc.pageCount} pages` : ''}
                        {' · '}
                        {Math.max(1, Math.round((doc.fileSizeBytes || 0) / 1024))} KB · Status: {doc.status}
                        {doc.hasDiagramsOrTables ? ' · Diagram/Table Review Flagged' : ''}
                      </p>
                      {doc.reviewNotes && (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{doc.reviewNotes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleProcessDoc(doc.id)}
                        disabled={processingDocId === doc.id}
                        className="min-h-[38px] px-3 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {processingDocId === doc.id ? 'Extracting...' : 'Process / Extract'}
                      </button>
                      {!doc.isApproved && (
                        <button
                          type="button"
                          onClick={() => handleApproveDoc(doc.id)}
                          className="min-h-[38px] px-3 rounded-xl bg-[#22C55E] text-white text-xs font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      {doc.extractedText && (
                        <button
                          type="button"
                          onClick={() => setInspectDocId(inspectDocId === doc.id ? null : doc.id)}
                          className="min-h-[38px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold cursor-pointer"
                        >
                          {inspectDocId === doc.id ? 'Hide Text' : 'Inspect Text'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteDocOriginal(doc.id)}
                        className="min-h-[38px] px-3 rounded-xl bg-red-500/12 text-red-500 text-xs font-semibold cursor-pointer"
                      >
                        Remove File
                      </button>
                    </div>
                  </div>
                  {inspectDocId === doc.id && doc.extractedText && (
                    <pre className="text-xs whitespace-pre-wrap max-h-64 overflow-y-auto rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] p-4 text-zinc-700 dark:text-zinc-300">
                      {doc.extractedText}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: KNOWLEDGE BASE */}
      {tab === 'knowledge' && (
        <div className="space-y-3">
          {chunks.map((chunk) => {
            const isEditing = editingChunkId === chunk.id;
            return (
              <div
                key={chunk.id}
                className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {topicTitleById.get(chunk.topicId) ?? `Topic #${chunk.topicId}`} · {chunk.sourcePage}
                      {chunk.needsReview ? ' · Needs Review' : ''}
                    </p>
                    {!isEditing && (
                      <h3 className="font-display font-bold text-base text-[#14141F] dark:text-white mt-0.5">
                        {chunk.heading}
                      </h3>
                    )}
                  </div>
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChunkId(chunk.id);
                        setEditChunkHeading(chunk.heading);
                        setEditChunkContent(chunk.content);
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={editChunkHeading}
                      onChange={(e) => setEditChunkHeading(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm"
                    />
                    <textarea
                      rows={4}
                      value={editChunkContent}
                      onChange={(e) => setEditChunkContent(e.target.value)}
                      className="w-full rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 p-3 text-xs sm:text-sm"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveChunk(chunk.id)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#22C55E] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save & Mark Reviewed
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChunkId(null)}
                        className="min-h-[38px] px-3 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {chunk.content}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: QUESTIONS MODERATION & BATCH GENERATION */}
      {tab === 'questions' && (
        <div className="space-y-5">
          {/* AI Batch Pre-Generation Bar */}
          <form
            onSubmit={handleGenerateBatch}
            className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[180px]">
              <label className="block text-xs font-semibold text-zinc-500 mb-1">Topic for AI Batch</label>
              <select
                value={genTopicId}
                onChange={(e) => setGenTopicId(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-xs"
              >
                <option value={0}>All CSC 103 Topics</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-500 mb-1">Count</label>
              <select
                value={genCount}
                onChange={(e) => setGenCount(Number(e.target.value))}
                className="min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-xs"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-500 mb-1">Target</label>
              <select
                value={genUsage}
                onChange={(e) => setGenUsage(e.target.value as 'game' | 'cbt' | 'flashcard')}
                className="min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-xs"
              >
                <option value="game">Multiplayer Game</option>
                <option value="cbt">CBT Exam</option>
                <option value="flashcard">Flashcards</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={generatingBatch}
              className="min-h-[42px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generatingBatch ? 'Generating...' : 'Pre-Generate Batch'}</span>
            </button>
          </form>

          {/* Filters */}
          <div className="flex flex-wrap gap-2">
            <select
              value={qStatusFilter}
              onChange={(e) => setQStatusFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 px-3 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="approved">Approved</option>
              <option value="pending_review">Pending Review</option>
              <option value="rejected">Rejected</option>
            </select>
            <select
              value={qTopicFilter}
              onChange={(e) => setQTopicFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 px-3 text-xs"
            >
              <option value="all">All Topics</option>
              {topics.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.title}
                </option>
              ))}
            </select>
            <select
              value={qDiffFilter}
              onChange={(e) => setQDiffFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 px-3 text-xs"
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>

          <div className="space-y-3">
            {questions.map((q) => (
              <div
                key={q.id}
                className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    #{q.id} · {topicTitleById.get(q.topicId) ?? 'CSC 103'} · {q.difficulty} · {q.approvalStatus} · {q.sourceType}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {q.approvalStatus !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleQuestionModeration(q.id, 'approved')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#22C55E]/15 text-[#16A34A] dark:text-[#4ADE80] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                    )}
                    {q.approvalStatus !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => handleQuestionModeration(q.id, 'rejected')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#FF7A45]/15 text-[#EA580C] dark:text-[#FF7A45] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q.id)}
                      aria-label={`Delete question ${q.id}`}
                      className="min-h-[34px] px-2.5 rounded-lg bg-red-500/12 text-red-500 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="font-display font-semibold text-sm sm:text-base text-[#14141F] dark:text-white">
                  {q.questionText}
                </p>
                <p className="text-xs sm:text-sm text-[#16A34A] dark:text-[#4ADE80] font-medium">
                  Answer: {q.answerText}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{q.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: LIVE GAMES MONITOR */}
      {tab === 'rooms' && (
        <div className="space-y-3">
          {rooms.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 text-sm text-zinc-500">
              No multiplayer games created yet.
            </div>
          ) : (
            rooms.map((room) => (
              <div
                key={room.id}
                className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="font-display font-bold text-base text-[#14141F] dark:text-white">
                    {room.name} <span className="font-mono-num text-[#7C5CFF] ml-1">({room.code})</span>
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Host: {room.hostDisplayName} · {room.visibility} · {room.status} · {room.questionMode}
                  </p>
                </div>
                {room.status !== 'finished' && (
                  <div className="flex items-center gap-2">
                    {room.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleRoomAdminAction(room.code, 'pause')}
                        className="min-h-[36px] px-3 rounded-xl bg-[#FACC15]/20 text-xs font-semibold cursor-pointer"
                      >
                        Pause
                      </button>
                    )}
                    {room.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => handleRoomAdminAction(room.code, 'resume')}
                        className="min-h-[36px] px-3 rounded-xl bg-[#22C55E]/20 text-xs font-semibold cursor-pointer"
                      >
                        Resume
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRoomAdminAction(room.code, 'end')}
                      className="min-h-[36px] px-3 rounded-xl bg-red-500/15 text-red-500 text-xs font-semibold cursor-pointer"
                    >
                      End Game
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 6: AI PROVIDERS & PLATFORM SETTINGS */}
      {tab === 'settings' && settings && (
        <form onSubmit={handleSaveSettings} className="space-y-6 max-w-3xl">
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#7C5CFF]" />
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                AI Provider Status & Models
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              API keys are loaded exclusively from server environment variables and are never exposed to browsers.
            </p>

            <div className="space-y-3">
              {(['gemini', 'openrouter', 'groq'] as const).map((prov) => {
                const configured = settings.providerAvailability[prov];
                return (
                  <div
                    key={prov}
                    className="rounded-2xl bg-[#F6F6FB] dark:bg-[#101017] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex-1 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="font-display font-bold text-sm uppercase text-[#14141F] dark:text-white">
                          {prov}
                        </span>
                        <span
                          className={`text-xs font-semibold ${configured ? 'text-[#22C55E]' : 'text-zinc-500'}`}
                        >
                          {configured ? 'Server Key Configured' : 'Env Key Not Set'}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={settings.aiConfig.models[prov] ?? ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            aiConfig: {
                              ...settings.aiConfig,
                              models: { ...settings.aiConfig.models, [prov]: e.target.value },
                            },
                          })
                        }
                        className="w-full min-h-[38px] rounded-xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 px-3 text-xs font-mono-num"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTestProvider(prov)}
                      disabled={testingProvider === prov || !configured}
                      className="min-h-[40px] px-4 rounded-xl bg-[#7C5CFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{testingProvider === prov ? 'Testing...' : 'Test Connection'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4">
            <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
              Platform Limits & Quotas
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">Max Game Participants</label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={settings.platformLimits.maxRoomParticipants}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      platformLimits: {
                        ...settings.platformLimits,
                        maxRoomParticipants: Number(e.target.value) || 30,
                      },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">Max Group CBT Participants</label>
                <input
                  type="number"
                  min={2}
                  max={100}
                  value={settings.platformLimits.maxGroupCbtParticipants}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      platformLimits: {
                        ...settings.platformLimits,
                        maxGroupCbtParticipants: Number(e.target.value) || 50,
                      },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">Max AI Batch Size</label>
                <input
                  type="number"
                  min={5}
                  max={30}
                  value={settings.aiConfig.maxBatchSize}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      aiConfig: { ...settings.aiConfig, maxBatchSize: Number(e.target.value) || 20 },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">Daily AI Generation Limit</label>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  value={settings.aiConfig.dailyGenerationLimit}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      aiConfig: { ...settings.aiConfig, dailyGenerationLimit: Number(e.target.value) || 500 },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#F6F6FB] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-3 text-sm font-mono-num"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[44px] px-6 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingSettings ? 'Saving Settings...' : 'Save Settings'}
            </button>
          </div>
        </form>
      )}
      {/* TAB: REGISTERED USERS */}
      {tab === 'users' && (
        <div className="space-y-5" data-testid="admin-users-panel">
          {/* Summary Stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Signed-In Users</p>
              <p className="font-mono-num text-2xl font-extrabold text-[#14141F] dark:text-white mt-1">
                {usersData?.summary.totalUsers ?? 0}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Active Now</p>
              <p className="font-mono-num text-2xl font-extrabold text-[#22C55E] mt-1">
                {usersData?.summary.activeNow ?? 0}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-4">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Total Points</p>
              <p className="font-mono-num text-2xl font-extrabold text-[#7C5CFF] mt-1">
                {usersData?.summary.totalPoints ?? 0}
              </p>
            </div>
          </div>

          {/* Search & Active Filter */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by name, email, or feature..."
                aria-label="Search registered users"
                className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 text-sm text-[#14141F] dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => setOnlyActiveUsers((v) => !v)}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                onlyActiveUsers
                  ? 'bg-[#22C55E]/15 border-[#22C55E]/50 text-[#15803D] dark:text-[#4ADE80]'
                  : 'bg-white dark:bg-[#171721] border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  onlyActiveUsers ? 'bg-[#22C55E]' : 'bg-zinc-400'
                }`}
              />
              <span>Active Now Only</span>
            </button>
          </div>

          {/* Simple Registered Users List */}
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Users className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="font-display font-bold text-sm text-[#14141F] dark:text-white">
                  {usersData?.users.length ? 'No matching users found' : 'No signed-in users yet'}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Registered accounts appear here automatically once users sign in with Google.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/6 dark:divide-white/8">
                {filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    data-testid="admin-user-row"
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                  >
                    {/* Left: Avatar + Name + Email */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        {u.avatarUrl ? (
                          <img
                            src={u.avatarUrl}
                            alt={u.displayName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-xl object-cover border border-black/10 dark:border-white/10"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] font-display font-bold text-sm flex items-center justify-center">
                            {u.displayName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <span
                          title={u.isActive ? 'Active now' : 'Offline'}
                          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-[#171721] ${
                            u.isActive ? 'bg-[#22C55E]' : 'bg-zinc-400 dark:bg-zinc-600'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-display font-bold text-sm text-[#14141F] dark:text-white truncate">
                            {u.displayName}
                          </p>
                          {u.role === 'super_admin' && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[#FF7A45]/15 text-[#EA580C] dark:text-[#FF7A45] text-[10px] font-bold uppercase shrink-0">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {u.email}
                        </p>
                      </div>
                    </div>

                    {/* Right: Most Used Feature, Points, Status / Last Seen */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-5 text-xs shrink-0 pl-13 sm:pl-0">
                      <div className="min-w-[110px]">
                        <p className="text-[10px] uppercase tracking-wide text-zinc-400">Most Used</p>
                        <p className="font-semibold text-[#14141F] dark:text-white mt-0.5">
                          {u.mostUsedFeature}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono-num">
                          {u.gamesPlayed}g · {u.cbtCompleted} cbt · {u.cardsStudied} cards
                        </p>
                      </div>

                      <div className="min-w-[74px] sm:text-right">
                        <p className="text-[10px] uppercase tracking-wide text-zinc-400">Points</p>
                        <p className="font-mono-num font-bold text-sm text-[#7C5CFF] inline-flex items-center gap-1 mt-0.5">
                          <Trophy className="w-3.5 h-3.5 text-[#FACC15]" />
                          <span>{u.currentPoints}</span>
                        </p>
                      </div>

                      <div className="min-w-[92px] sm:text-right">
                        <p className="text-[10px] uppercase tracking-wide text-zinc-400">Status</p>
                        {u.isActive ? (
                          <p className="font-semibold text-[#22C55E] inline-flex items-center gap-1.5 mt-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                            <span>Active now</span>
                          </p>
                        ) : (
                          <p className="font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {formatRelativeLastSeen(u.lastSeenAt)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminView;

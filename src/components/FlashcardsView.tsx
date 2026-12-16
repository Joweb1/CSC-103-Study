import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Download,
  FolderPlus,
  Info,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { abbreviateSourceTitle, truncateText } from '../lib/flashcardFormat';
import {
  deleteLocalCollection,
  getAllLocalCardProgress,
  getLocalCollections,
  getOfflineCards,
  saveLocalCardProgress,
  saveLocalCollection,
  saveOfflineBundle,
  type LocalCollection,
} from '../lib/offlineDb';
import type { AuthState, CourseTopic, FlashcardItem } from '../types';
import { EmptyStateSvg, TopicIllustrationSvg } from './Illustrations';
import { GenerationLoaderOverlay } from './GenerationLoaderOverlay';
import { FlashcardExplanationModal } from './AppPopups';

interface FlashcardsViewProps {
  isOnline: boolean;
  authState: AuthState;
  topics: CourseTopic[];
  viewMode?: 'decks' | 'saved';
  initialDeckTopicId?: number | null;
  onClearInitialDeck: () => void;
  onDeckOpenChange?: (isOpen: boolean) => void;
  onRefreshCourses: () => void;
  onOfflineChange?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  isOnline,
  authState,
  topics,
  viewMode = 'decks',
  initialDeckTopicId,
  onClearInitialDeck,
  onDeckOpenChange,
  onRefreshCourses,
  onOfflineChange,
  onNotify,
}) => {
  const [selectedTopic, setSelectedTopic] = useState<CourseTopic | null>(null);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showExplanationModal, setShowExplanationModal] = useState(false);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [savedCards, setSavedCards] = useState<FlashcardItem[]>([]);
  const [offlineTopicIds, setOfflineTopicIds] = useState<Set<number>>(new Set());

  // Personal collections (persisted in IndexedDB + synced to account when signed in)
  const [collections, setCollections] = useState<LocalCollection[]>([]);
  const [newColName, setNewColName] = useState('');
  const [newColDesc, setNewColDesc] = useState('');

  // AI flashcard generation state (supports single subject, multi-subject, or Select All Subjects)
  const [genTopicIds, setGenTopicIds] = useState<number[]>([]);
  const [genCount, setGenCount] = useState<5 | 10 | 20>(5);
  const [generating, setGenerating] = useState(false);
  const [showGenModal, setShowGenModal] = useState(false);

  useEffect(() => {
    if (topics.length > 0 && genTopicIds.length === 0) {
      setGenTopicIds([topics[0].id]);
    }
  }, [topics, genTopicIds.length]);

  useEffect(() => {
    getLocalCollections().then(setCollections);
  }, []);

  useEffect(() => {
    getOfflineCards().then((cachedCards) => {
      setOfflineTopicIds(new Set(cachedCards.map((c) => c.topicId)));
    });
  }, [topics, selectedTopic]);

  useEffect(() => {
    onDeckOpenChange?.(Boolean(selectedTopic));
    return () => {
      onDeckOpenChange?.(false);
    };
  }, [selectedTopic, onDeckOpenChange]);

  useEffect(() => {
    if (viewMode === 'saved') {
      Promise.all([getOfflineCards(), getAllLocalCardProgress()]).then(([allCards, prog]) => {
        const savedIds = new Set(prog.filter((p) => p.saved).map((p) => p.questionId));
        setSavedCards(
          allCards
            .filter((c) => savedIds.has(c.id))
            .map((c) => {
              const p = prog.find((x) => x.questionId === c.id);
              return { ...c, userStatus: p?.status ?? null, saved: true };
            })
        );
      });
    }
  }, [viewMode, selectedTopic]);

  const openSavedCardsDeck = () => {
    if (savedCards.length === 0) return;
    setSelectedTopic({
      id: -1,
      courseId: 1,
      lectureId: null,
      slug: 'saved-cards',
      title: 'Saved Cards',
      subtopic: 'Bookmarked CSC 103 Revision',
      description: 'Your bookmarked flashcards',
      accentColor: '#FF7A45',
      illustrationKey: 'binary',
      estimatedMinutes: Math.max(3, Math.ceil(savedCards.length * 0.6)),
      isNew: false,
      cardCount: savedCards.length,
      knownCount: savedCards.filter((c) => c.userStatus === 'known').length,
      savedCount: savedCards.length,
      completionPct: 0,
    });
    setCards(savedCards);
    setCardIndex(0);
    setFlipped(false);
  };

  const openDeck = async (topic: CourseTopic) => {
    setSelectedTopic(topic);
    setCardIndex(0);
    setFlipped(false);
    setLoadingDeck(true);

    try {
      const localProg = await getAllLocalCardProgress();
      const progMap = new Map(localProg.map((p) => [p.questionId, p]));

      if (isOnline) {
        const res = await apiFetch(`/api/flashcards/deck/${topic.id}`);
        if (res.ok) {
          const data = await res.json();
          const merged: FlashcardItem[] = (data.cards ?? []).map((c: FlashcardItem) => ({
            ...c,
            userStatus: c.userStatus ?? progMap.get(c.id)?.status ?? null,
            saved: c.saved ?? progMap.get(c.id)?.saved ?? false,
          }));
          setCards(merged);
          await saveOfflineBundle([topic], merged);
          if (merged.length > 0) {
            setOfflineTopicIds((prev) => new Set(prev).add(topic.id));
            onOfflineChange?.();
          }
          setLoadingDeck(false);
          return;
        }
      }

      // Offline fallback from IndexedDB
      const cached = await getOfflineCards(topic.id);
      setCards(
        cached.map((c) => ({
          ...c,
          userStatus: progMap.get(c.id)?.status ?? null,
          saved: progMap.get(c.id)?.saved ?? false,
        }))
      );
    } finally {
      setLoadingDeck(false);
    }
  };

  useEffect(() => {
    if (initialDeckTopicId && topics.length > 0) {
      const target = topics.find((t) => t.id === initialDeckTopicId);
      if (target) {
        void openDeck(target);
      }
      onClearInitialDeck();
    }
  }, [initialDeckTopicId, topics]);

  const handleMarkCard = async (status: 'known' | 'needs_revision', toggleSaved?: boolean) => {
    const current = cards[cardIndex];
    if (!current) return;
    const nextSaved = toggleSaved !== undefined ? toggleSaved : Boolean(current.saved);

    setCards((prev) =>
      prev.map((c, idx) => (idx === cardIndex ? { ...c, userStatus: status, saved: nextSaved } : c))
    );
    await saveLocalCardProgress(current.id, status, nextSaved);

    if (isOnline && authState.authenticated) {
      void apiFetch('/api/flashcards/progress', {
        method: 'POST',
        body: JSON.stringify({ questionId: current.id, status, saved: nextSaved }),
      });
    }
  };

  const handleDownloadDeck = async (topic: CourseTopic) => {
    if (!isOnline) {
      onNotify('Connect to the internet to download fresh decks.', 'error');
      return;
    }
    const res = await apiFetch(`/api/flashcards/offline-bundle?topicId=${topic.id}`);
    if (!res.ok) {
      onNotify('Could not download deck right now.', 'error');
      return;
    }
    const data = await res.json();
    const downloadedCards = data.cards ?? [];
    await saveOfflineBundle([topic], downloadedCards);
    if (downloadedCards.length > 0) {
      setOfflineTopicIds((prev) => new Set(prev).add(topic.id));
      onOfflineChange?.();
    }
    onNotify(`Saved "${topic.title}" (${downloadedCards.length} cards) to offline storage.`, 'success');
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newColName.trim().length < 2) return;
    const col: LocalCollection = {
      id: `col_${Date.now()}`,
      name: newColName.trim(),
      description: newColDesc.trim(),
      cardIds: cards.filter((c) => c.saved).map((c) => c.id),
      updatedAt: Date.now(),
    };
    await saveLocalCollection(col);
    if (isOnline && authState.authenticated) {
      void apiFetch('/api/flashcards/collections', {
        method: 'POST',
        body: JSON.stringify({ name: col.name, description: col.description, cardIds: col.cardIds }),
      });
    }
    setCollections((prev) => [col, ...prev]);
    setNewColName('');
    setNewColDesc('');
    onNotify(`Personal collection "${col.name}" created and saved offline.`, 'success');
  };

  const handleDeleteCollection = async (id: string) => {
    await deleteLocalCollection(id);
    setCollections((prev) => prev.filter((c) => c.id !== id));
    onNotify('Collection removed from device.', 'info');
  };

  const handleGenerateCards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('AI flashcard generation requires an internet connection.', 'error');
      return;
    }
    const allSelected = topics.length > 0 && genTopicIds.length === topics.length;
    if (!allSelected && genTopicIds.length === 0) {
      onNotify('Please select at least one subject or tap Select All Subjects.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const payload = allSelected
        ? { allTopics: true, topicIds: genTopicIds, count: genCount }
        : genTopicIds.length === 1
          ? { topicId: genTopicIds[0], count: genCount }
          : { topicIds: genTopicIds, count: genCount };
      const res = await apiFetch('/api/flashcards/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI generation unavailable.');
      onNotify(`Generated ${data.generatedCount} new grounded flashcards via ${data.provider}!`, 'success');
      setShowGenModal(false);
      onRefreshCourses();
      if (selectedTopic && (allSelected || genTopicIds.includes(selectedTopic.id))) {
        void openDeck(selectedTopic);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  // =========================================================================
  // DECK STUDY FLIP VIEW
  // =========================================================================
  if (selectedTopic) {
    const currentCard = cards[cardIndex];
    const knownInDeck = cards.filter((c) => c.userStatus === 'known').length;

    return (
      <div className="space-y-6 pb-8 max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedTopic(null)}
            className="min-h-[42px] px-3.5 rounded-xl bg-black/6 dark:bg-white/10 text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>All Decks</span>
          </button>

          <div className="text-right">
            <p className="font-display font-bold text-base text-[#14141F] dark:text-white">
              {selectedTopic.title}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono-num">
              Card {cards.length > 0 ? cardIndex + 1 : 0} / {cards.length} · {knownInDeck} known
            </p>
          </div>
        </div>

        {loadingDeck ? (
          <>
            <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-12 text-center text-sm text-zinc-500">
              Preparing flashcards...
            </div>
            <GenerationLoaderOverlay
              open={true}
              variant="flashcards"
              title="Preparing Study Flashcards"
            />
          </>
        ) : !currentCard ? (
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-10 text-center flex flex-col items-center">
            <EmptyStateSvg variant="cards" className="w-28 h-24" />
            <p className="font-display font-bold text-lg text-[#14141F] dark:text-white mt-3">
              No cached cards in this deck
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Connect online to download this deck for offline study.
            </p>
          </div>
        ) : (
          <>
            <div className="card-perspective">
              <div className={`card-flip-inner ${flipped ? 'is-flipped' : ''}`}>
                {/* Front Side */}
                <div
                  aria-hidden={flipped}
                  className={`card-face relative rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 p-5 sm:p-8 min-h-[300px] sm:min-h-[320px] flex flex-col justify-between overflow-hidden ${
                    flipped ? 'pointer-events-none' : ''
                  }`}
                >
                  <button
                    type="button"
                    tabIndex={flipped ? -1 : 0}
                    onClick={() => setFlipped(true)}
                    aria-label="Flip flashcard to reveal answer"
                    data-testid="flashcard-flip-front"
                    className="absolute inset-0 z-10 rounded-3xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7C5CFF]"
                  />

                  <div className="relative z-0 flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
                    <span
                      className="truncate min-w-0"
                      title={`${currentCard.subtopic} · ${currentCard.lectureRef} · ${currentCard.sourcePage}`}
                    >
                      {truncateText(currentCard.subtopic, 26)} · {abbreviateSourceTitle('', currentCard.lectureRef, 12)}
                    </span>
                    <span className="capitalize shrink-0 px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/8 text-[11px] font-semibold">
                      {currentCard.difficulty}
                    </span>
                  </div>

                  <p
                    className={`relative z-0 font-display font-bold text-[#14141F] dark:text-white leading-snug my-5 break-words ${
                      currentCard.questionText.length > 170
                        ? 'text-base sm:text-lg'
                        : currentCard.questionText.length > 105
                          ? 'text-lg sm:text-xl'
                          : 'text-xl sm:text-2xl'
                    }`}
                  >
                    {currentCard.questionText}
                  </p>

                  <div className="relative z-0 flex items-center justify-between gap-2 text-xs text-[#7C5CFF] font-semibold">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <RotateCw className="w-4 h-4 shrink-0" />
                      <span className="truncate">Tap card to flip for answer</span>
                    </span>
                    <span className="shrink-0">
                      {currentCard.userStatus === 'known' ? 'Marked Known' : 'Studying'}
                    </span>
                  </div>
                </div>

                {/* Back Side — Clean Answer Only (Explanation opens in popup) */}
                <div
                  aria-hidden={!flipped}
                  className={`card-face card-face-back absolute inset-0 rounded-3xl bg-[#1D1838] text-white border border-[#7C5CFF]/40 p-5 sm:p-8 flex flex-col justify-between overflow-hidden ${
                    !flipped ? 'pointer-events-none' : ''
                  }`}
                >
                  <button
                    type="button"
                    tabIndex={flipped ? 0 : -1}
                    onClick={() => setFlipped(false)}
                    aria-label="Flip flashcard back to question"
                    data-testid="flashcard-flip-back"
                    className="absolute inset-0 z-10 rounded-3xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                  />

                  <div className="relative z-0 flex items-center justify-between gap-2 text-xs text-[#C7B8FF] min-w-0">
                    <span className="font-semibold shrink-0">Answer</span>
                    <span
                      data-testid="flashcard-source-label"
                      title={`${currentCard.sourceDocument} (${currentCard.sourcePage})`}
                      className="truncate min-w-0 max-w-[65%] text-right px-2 py-0.5 rounded-lg bg-white/10 text-[11px] font-medium"
                    >
                      {abbreviateSourceTitle(currentCard.sourceDocument, currentCard.lectureRef, 22)}
                    </span>
                  </div>

                  <div className="relative z-0 my-3 overflow-hidden">
                    <p
                      className={`font-display font-bold text-[#FACC15] leading-snug break-words ${
                        currentCard.answerText.length > 160
                          ? 'text-sm sm:text-base'
                          : currentCard.answerText.length > 90
                            ? 'text-base sm:text-lg'
                            : 'text-xl sm:text-2xl'
                      }`}
                    >
                      {currentCard.answerText}
                    </p>
                  </div>

                  <div className="relative flex items-center justify-between gap-2 pt-2">
                    <span className="relative z-0 text-[11px] sm:text-xs text-[#C7B8FF] truncate">
                      Tap card to flip back
                    </span>
                    {currentCard.explanation && (
                      <button
                        type="button"
                        tabIndex={flipped ? 0 : -1}
                        data-testid="see-more-explanation-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowExplanationModal(true);
                        }}
                        className="relative z-20 min-h-[34px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                      >
                        <Info className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>See More Explanation</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <FlashcardExplanationModal
              open={showExplanationModal}
              answerText={currentCard.answerText}
              explanation={currentCard.explanation}
              sourceLabel={`${currentCard.lectureRef} · ${currentCard.sourceDocument} · ${currentCard.sourcePage}`}
              onClose={() => setShowExplanationModal(false)}
            />

            {/* Study Action Controls */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => handleMarkCard('needs_revision')}
                className={`min-h-[48px] rounded-2xl text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                  currentCard.userStatus === 'needs_revision'
                    ? 'bg-[#FF7A45] text-white border-[#FF7A45]'
                    : 'bg-white dark:bg-[#171721] text-[#14141F] dark:text-white border-black/10 dark:border-white/10'
                }`}
              >
                Needs Revision
              </button>
              <button
                type="button"
                onClick={() => handleMarkCard('known')}
                className={`min-h-[48px] rounded-2xl text-xs sm:text-sm font-semibold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  currentCard.userStatus === 'known'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-[#171721] text-[#14141F] dark:text-white border-black/10 dark:border-white/10'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Known</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleMarkCard(currentCard.userStatus ?? 'needs_revision', !currentCard.saved)
                }
                className={`min-h-[48px] rounded-2xl text-xs sm:text-sm font-semibold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  currentCard.saved
                    ? 'bg-[#7C5CFF] text-white border-[#7C5CFF]'
                    : 'bg-white dark:bg-[#171721] text-[#14141F] dark:text-white border-black/10 dark:border-white/10'
                }`}
              >
                <Bookmark className="w-4 h-4" />
                <span>{currentCard.saved ? 'Saved' : 'Save Card'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={cardIndex === 0}
                onClick={() => {
                  setFlipped(false);
                  setShowExplanationModal(false);
                  setCardIndex((i) => Math.max(0, i - 1));
                }}
                className="min-h-[48px] px-5 rounded-2xl bg-black/6 dark:bg-white/10 disabled:opacity-40 text-sm font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                disabled={cardIndex >= cards.length - 1}
                onClick={() => {
                  setFlipped(false);
                  setShowExplanationModal(false);
                  setCardIndex((i) => Math.min(cards.length - 1, i + 1));
                }}
                className="min-h-[48px] px-5 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <span>Next Card</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // =========================================================================
  // STUDY DECKS (2-COLUMN GRID ON ALL SCREENS) OR SAVED PRACTICE
  // =========================================================================
  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14141F] dark:text-white">
            {viewMode === 'saved' ? 'Saved Practice' : 'Study Decks'}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {viewMode === 'saved'
              ? 'Your bookmarked flashcards and personal offline collections.'
              : 'Flip through CSC 103 topics and download decks for offline revision.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGenModal(true)}
            className="min-h-[42px] px-3.5 sm:px-4 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Generate Cards</span>
          </button>
        </div>
      </div>

      {viewMode === 'decks' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
          {topics.map((topic) => {
            const isOfflineSaved = offlineTopicIds.has(topic.id);
            return (
              <div key={topic.id} className="stacked-deck">
                <div className="relative z-10 rounded-2xl sm:rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-3.5 sm:p-5 flex flex-col justify-between h-full">
                  {isOfflineSaved && (
                    <span
                      title="Saved offline"
                      aria-label="Saved offline"
                      data-testid={`offline-saved-badge-${topic.id}`}
                      className="absolute -top-1.5 -right-1.5 z-20 inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-[#F6F6FA] dark:ring-[#0C0C11]"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </span>
                  )}

                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {topic.cardCount} cards · {topic.estimatedMinutes}m
                        </p>
                        <h2 className="font-display font-bold text-sm sm:text-lg text-[#14141F] dark:text-white mt-1 leading-snug line-clamp-2">
                          {topic.title}
                        </h2>
                        <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                          {topic.subtopic}
                        </p>
                      </div>
                      <TopicIllustrationSvg kind={topic.illustrationKey} className="w-10 h-10 sm:w-14 sm:h-14 shrink-0" />
                    </div>

                    <p className="hidden sm:block text-xs text-zinc-600 dark:text-zinc-300 mt-3 line-clamp-2">
                      {topic.description}
                    </p>
                  </div>

                  <div className="mt-3.5 sm:mt-5 space-y-2.5 sm:space-y-3">
                    <div className="h-1.5 w-full rounded-full bg-black/6 dark:bg-white/8 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(topic.completionPct, 8)}%`,
                          backgroundColor: topic.accentColor,
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => void openDeck(topic)}
                        className="flex-1 min-h-[38px] sm:min-h-[42px] rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-[11px] sm:text-xs font-semibold cursor-pointer px-2"
                      >
                        Open Deck
                      </button>
                      {!isOfflineSaved && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadDeck(topic)}
                          aria-label={`Download ${topic.title} for offline study`}
                          className="min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] rounded-xl bg-black/6 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 flex items-center justify-center hover:text-[#7C5CFF] cursor-pointer shrink-0"
                        >
                          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Bookmarked Flashcards Quick-Study Banner */}
          <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#FF7A45]/15 text-[#FF7A45] flex items-center justify-center shrink-0">
                <Bookmark className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                  Bookmarked Flashcards ({savedCards.length})
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {savedCards.length > 0
                    ? 'Review every card you saved across CSC 103 decks.'
                    : 'Tap "Save Card" while studying any deck to pin tricky concepts here.'}
                </p>
              </div>
            </div>
            {savedCards.length > 0 && (
              <button
                type="button"
                onClick={openSavedCardsDeck}
                className="min-h-[42px] px-4 rounded-xl bg-[#FF7A45] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer"
              >
                Study Saved Cards
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateCollection}
            className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <FolderPlus className="w-5 h-5 text-[#7C5CFF]" />
              <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white">
                Create Personal Collection
              </h2>
            </div>
            <div>
              <label htmlFor="col-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Collection Title
              </label>
              <input
                id="col-name"
                type="text"
                required
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="e.g. Midterm Revision Must-Knows"
                className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="col-desc" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                Notes (Optional)
              </label>
              <input
                id="col-desc"
                type="text"
                value={newColDesc}
                onChange={(e) => setNewColDesc(e.target.value)}
                placeholder="Tricky Boolean & Two's Complement cards"
                className="w-full min-h-[46px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm text-[#14141F] dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold cursor-pointer"
            >
              Save Collection Offline
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {collections.length === 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-10 text-center flex flex-col items-center">
                <EmptyStateSvg variant="cards" className="w-28 h-24" />
                <p className="font-display font-bold text-base text-[#14141F] dark:text-white mt-3">
                  No personal collections yet
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Create a custom deck on the left. Collections remain accessible offline in IndexedDB.
                </p>
              </div>
            ) : (
              collections.map((c) => (
                <div
                  key={c.id}
                  className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 flex items-center justify-between gap-4"
                >
                  <div>
                    <h3 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                      {c.name}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {c.description || 'Personal offline collection'} · {c.cardIds.length} cards
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCollection(c.id)}
                    aria-label={`Delete collection ${c.name}`}
                    className="p-2.5 rounded-xl text-zinc-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        </div>
      )}

      {/* AI Flashcard Generation Modal */}
      {showGenModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gen-modal-title"
        >
          <form
            onSubmit={handleGenerateCards}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/10 p-6 space-y-5"
          >
            <div>
              <h2 id="gen-modal-title" className="font-display font-bold text-xl text-[#14141F] dark:text-white">
                Generate AI Flashcards
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Grounded strictly in the CSC 103 course knowledge base.
              </p>
            </div>

            <div>
              {(() => {
                const allSubjectsSelected =
                  topics.length > 0 && genTopicIds.length === topics.length;
                return (
                  <>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        Select Subjects ({genTopicIds.length}/{topics.length})
                      </span>
                      <button
                        type="button"
                        data-testid="gen-select-all-subjects"
                        onClick={() =>
                          setGenTopicIds(allSubjectsSelected ? [] : topics.map((t) => t.id))
                        }
                        className={`min-h-[32px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                          allSubjectsSelected
                            ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#16A34A] dark:text-[#4ADE80]'
                            : 'bg-[#7C5CFF]/12 border-[#7C5CFF]/40 text-[#7C5CFF] hover:bg-[#7C5CFF]/20'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center ${
                            allSubjectsSelected
                              ? 'bg-[#22C55E] text-white'
                              : 'border border-[#7C5CFF]/60'
                          }`}
                        >
                          {allSubjectsSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <span>{allSubjectsSelected ? 'All Subjects Selected' : 'Select All Subjects'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-0.5">
                      {topics.map((t) => {
                        const active = genTopicIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setGenTopicIds((prev) =>
                                prev.includes(t.id)
                                  ? prev.filter((id) => id !== t.id)
                                  : [...prev, t.id]
                              )
                            }
                            className={`w-full text-left min-h-[44px] px-3.5 py-2 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#7C5CFF]/12 border-[#7C5CFF] text-[#14141F] dark:text-white font-semibold'
                                : 'bg-[#F3F3FA] dark:bg-[#101017] border-black/8 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            <span className="truncate">{t.title}</span>
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-[#22C55E] text-white'
                                  : 'border border-black/15 dark:border-white/15'
                              }`}
                              aria-hidden="true"
                            >
                              {active && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                Number of Flashcards
              </span>
              <div className="grid grid-cols-3 gap-2">
                {([5, 10, 20] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setGenCount(cnt)}
                    className={`min-h-[44px] rounded-xl font-mono-num text-sm font-bold cursor-pointer ${
                      genCount === cnt
                        ? 'bg-[#7C5CFF] text-white'
                        : 'bg-black/6 dark:bg-white/10 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {cnt} Cards
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowGenModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-black/6 dark:bg-white/10 text-sm font-semibold text-[#14141F] dark:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating || !isOnline || genTopicIds.length === 0}
                className="min-h-[44px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {generating ? 'Generating...' : `Generate ${genCount} Cards`}
              </button>
            </div>
          </form>
        </div>
      )}

      <GenerationLoaderOverlay
        open={generating}
        variant="flashcards"
        title="Generating AI Flashcards"
      />
    </div>
  );
};

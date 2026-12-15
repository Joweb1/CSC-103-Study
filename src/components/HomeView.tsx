import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Gamepad2, LogOut, RotateCcw } from 'lucide-react';
import type { ActiveMatchResumeInfo, CourseTopic, MainTab, PublicRoomSummary } from '../types';
import {
  CbtPracticeCardSvg,
  CourseEmblemSvg,
  FlashcardGameCardSvg,
  ResumeGameDiceSvg,
  SavedPracticeCardSvg,
  WhatsAppIconSvg,
} from './Illustrations';
import { buildWhatsAppShareUrl, getShareBaseUrl } from '../lib/whatsappShare';

interface HomeViewProps {
  topics: CourseTopic[];
  publicRooms: PublicRoomSummary[];
  offlineCardsCount: number;
  activeMatch: ActiveMatchResumeInfo | null;
  onNavigate: (tab: MainTab) => void;
  onOpenFlashcardChoice: () => void;
  onQuickJoinCode: (code: string) => void;
  onResumeMatch: (match: ActiveMatchResumeInfo) => void;
  onLeaveActiveMatch: (match: ActiveMatchResumeInfo) => void;
}

function formatCountdown(deadlineMs: number, nowMs: number): string {
  const remainingSec = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  topics,
  publicRooms,
  offlineCardsCount,
  activeMatch,
  onNavigate,
  onOpenFlashcardChoice,
  onQuickJoinCode,
  onResumeMatch,
  onLeaveActiveMatch,
}) => {
  const [quickCode, setQuickCode] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!activeMatch?.hostDisconnectDeadlineMs) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeMatch?.hostDisconnectDeadlineMs]);

  const totalCards = topics.reduce((sum, t) => sum + t.cardCount, 0);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase();
    if (cleaned.length >= 4) {
      onQuickJoinCode(cleaned);
    } else {
      onNavigate('play');
    }
  };

  return (
    <div className="space-y-6 pb-8 max-w-4xl mx-auto">
      {/* Top Hero Card: Replaced by Active Match Resume Card whenever an un-exited previous game is still live */}
      {activeMatch ? (
        <section
          data-testid="home-resume-match-card"
          className="rounded-3xl bg-white dark:bg-[#171721] border-2 border-[#7C5CFF]/45 p-5 sm:p-8 flex flex-col justify-between gap-5"
        >
          <div className="flex items-center gap-4 sm:gap-5">
            <ResumeGameDiceSvg className="w-20 h-20 sm:w-24 sm:h-24 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#7C5CFF]">
                  <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse" />
                  {activeMatch.isHost ? 'Your Hosted Game Is Still Active' : 'Previous Game Still Active'}
                </span>
                <span className="text-zinc-400" aria-hidden="true">·</span>
                <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                  Code {activeMatch.code}
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-[#14141F] dark:text-white mt-1 truncate">
                {activeMatch.name}
              </h1>

              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                {activeMatch.status === 'lobby'
                  ? `Waiting lobby · ${activeMatch.participantCount} player${activeMatch.participantCount === 1 ? '' : 's'} seated`
                  : activeMatch.pausedByHostDisconnect
                    ? activeMatch.isHost
                      ? 'Game paused while you were away — rejoin to resume immediately.'
                      : `Game paused · Waiting for host ${activeMatch.hostDisplayName}`
                    : activeMatch.status === 'paused'
                      ? `Game paused · Question #${activeMatch.currentQuestionNumber}`
                      : `Match in progress · Question #${activeMatch.currentQuestionNumber} · ${activeMatch.participantCount} players`}
              </p>

              {activeMatch.hostDisconnectDeadlineMs && (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Auto-closes in{' '}
                    <span className="font-mono-num">
                      {formatCountdown(activeMatch.hostDisconnectDeadlineMs, nowMs)}
                    </span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={() => onResumeMatch(activeMatch)}
              className="flex-1 min-h-[50px] px-6 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white font-display font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{activeMatch.isHost ? 'Rejoin & Continue Game' : 'Join Game Back'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onLeaveActiveMatch(activeMatch)}
              className="min-h-[50px] px-4 rounded-2xl bg-black/5 dark:bg-white/8 hover:bg-red-500/12 text-zinc-600 dark:text-zinc-300 hover:text-red-500 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
              <span>{activeMatch.isHost ? 'End Game' : 'Leave Game'}</span>
            </button>
          </div>
        </section>
      ) : (
        <section
          data-testid="home-default-hero-card"
          className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-8 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center gap-3 mb-4">
              <CourseEmblemSvg className="w-11 h-11 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[#7C5CFF]">CSC 103 · Exam Prep Arena</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {topics.length} topics · {totalCards} approved questions
                </p>
              </div>
            </div>

            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] text-[#14141F] dark:text-white">
              Study CSC 103 together, face to face.
            </h1>
          </div>

          <div className="mt-5 space-y-3.5">
            <form onSubmit={handleJoinSubmit} className="flex flex-col sm:flex-row gap-2.5">
              <label htmlFor="home-game-code" className="sr-only">
                Enter game code to join
              </label>
              <input
                id="home-game-code"
                type="text"
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value.toUpperCase().slice(0, 8))}
                placeholder="Enter 6-letter game code"
                className="flex-1 min-h-[48px] rounded-2xl bg-[#F3F3FA] dark:bg-[#101017] border border-black/10 dark:border-white/10 px-4 text-sm font-mono-num tracking-wider uppercase text-[#14141F] dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
              <button
                type="submit"
                className="min-h-[48px] px-6 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4" />
                <span>{quickCode.trim().length >= 4 ? 'Join Game' : 'Play Multiplayer'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  {publicRooms.length} live public game{publicRooms.length === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{offlineCardsCount} cards saved offline</span>
              </div>
              <a
                href={buildWhatsAppShareUrl(
                  `Study CSC 103 with me on CSC 103 Study! Live multiplayer flashcards, personal study decks & timed CBT exams: ${getShareBaseUrl()}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="home-whatsapp-share"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366]/14 hover:bg-[#25D366]/24 text-[#16A34A] dark:text-[#4ADE80] font-semibold transition-colors"
              >
                <WhatsAppIconSvg className="w-3.5 h-3.5" />
                <span>Share via WhatsApp</span>
              </a>
            </div>
          </div>
        </section>
      )}

      {/* Fixed 2+1 Practice Mode Grid (Unchanged Even on Small Screens, No Descriptions) */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4" aria-label="Practice modes">
        <button
          type="button"
          data-testid="home-flashcard-game-card"
          onClick={onOpenFlashcardChoice}
          className="col-span-1 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 hover:border-[#7C5CFF]/60 p-4 sm:p-6 flex flex-col items-center justify-center text-center gap-3 transition-all cursor-pointer group min-h-[156px] sm:min-h-[188px]"
        >
          <FlashcardGameCardSvg className="w-24 h-20 sm:w-28 sm:h-24 transition-transform group-hover:scale-105" />
          <h2 className="font-display font-bold text-sm sm:text-lg text-[#14141F] dark:text-white group-hover:text-[#7C5CFF] transition-colors leading-tight">
            Flashcard Game
          </h2>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('cbt')}
          className="col-span-1 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 hover:border-[#38BDF8]/60 p-4 sm:p-6 flex flex-col items-center justify-center text-center gap-3 transition-all cursor-pointer group min-h-[156px] sm:min-h-[188px]"
        >
          <CbtPracticeCardSvg className="w-24 h-20 sm:w-28 sm:h-24 transition-transform group-hover:scale-105" />
          <h2 className="font-display font-bold text-sm sm:text-lg text-[#14141F] dark:text-white group-hover:text-[#38BDF8] transition-colors leading-tight">
            CBT Practice
          </h2>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="col-span-2 rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 hover:border-[#FF7A45]/60 p-5 sm:p-6 flex items-center justify-between gap-4 transition-all cursor-pointer group min-h-[112px] sm:min-h-[128px]"
        >
          <div className="flex items-center gap-4 sm:gap-6 min-w-0">
            <SavedPracticeCardSvg className="w-28 h-16 sm:w-36 sm:h-20 shrink-0 transition-transform group-hover:scale-105" />
            <h2 className="font-display font-bold text-base sm:text-xl text-[#14141F] dark:text-white group-hover:text-[#FF7A45] transition-colors">
              Saved Practice
            </h2>
          </div>
          <span className="w-10 h-10 rounded-2xl bg-[#FF7A45]/12 text-[#FF7A45] flex items-center justify-center shrink-0 group-hover:bg-[#FF7A45] group-hover:text-white transition-colors">
            <ArrowRight className="w-5 h-5" />
          </span>
        </button>
      </section>

      {/* Compact How Multiplayer Works Strip */}
      <section className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
            How Multiplayer Works
          </h2>
          <CheckCircle2 className="w-4 h-4 text-[#7C5CFF]" />
        </div>
        <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
          <li>1. Sit together with phones and join one game code.</li>
          <li>2. Only the active questioner sees the answer card privately.</li>
          <li>3. Tap Correct (+1 pt, winner asks next) or Wrong (question passes).</li>
          <li>4. If nobody gets it, the questioner earns 1 point and asks again.</li>
        </ol>
      </section>
    </div>
  );
};

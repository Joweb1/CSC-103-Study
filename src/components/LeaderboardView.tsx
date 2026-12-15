import React, { useState } from 'react';
import { Gamepad2, RefreshCw, Trophy } from 'lucide-react';
import type { MainTab } from '../types';
import { EmptyStateSvg, MedalIllustrationSvg } from './Illustrations';

export interface LeaderboardEntry {
  displayName: string;
  totalScore: number;
  totalCorrect: number;
  gamesCount: number;
}

interface LeaderboardViewProps {
  isOnline: boolean;
  leaderboard: LeaderboardEntry[];
  onRefresh: () => Promise<void> | void;
  onNavigate: (tab: MainTab) => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  isOnline,
  leaderboard,
  onRefresh,
  onNavigate,
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const topThree = leaderboard.slice(0, 3);

  return (
    <div className="space-y-6 pb-8 max-w-4xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#FACC15]">CSC 103 Rankings</p>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#14141F] dark:text-white">
            Leaderboard
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            All-time multiplayer flashcard leaders across CSC 103 matches
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={!isOnline || refreshing}
            className="min-h-[42px] px-3.5 rounded-xl bg-black/5 dark:bg-white/8 text-xs font-semibold text-[#14141F] dark:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('play')}
            className="min-h-[42px] px-4 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Gamepad2 className="w-4 h-4" />
            <span>Play Match</span>
          </button>
        </div>
      </div>

      {leaderboard.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-8 sm:p-12 text-center flex flex-col items-center">
          <EmptyStateSvg variant="awards" className="w-28 h-24" />
          <h2 className="font-display font-bold text-lg text-[#14141F] dark:text-white mt-3">
            No ranked matches yet
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm">
            Host or join a live CSC 103 Flashcard Game with classmates to claim the #1 spot on the leaderboard.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('play')}
            className="mt-5 min-h-[46px] px-6 rounded-2xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Gamepad2 className="w-4 h-4" />
            <span>Launch Flashcard Game</span>
          </button>
        </div>
      ) : (
        <>
          {/* Top 3 Podium Cards */}
          <section className="grid grid-cols-3 gap-2.5 sm:gap-4" aria-label="Top three players">
            {topThree.map((entry, idx) => {
              const tier = idx === 0 ? 'gold' : idx === 1 ? 'silver' : 'bronze';
              return (
                <div
                  key={`${entry.displayName}-${idx}`}
                  className={`rounded-3xl bg-white dark:bg-[#171721] border p-3.5 sm:p-5 flex flex-col items-center text-center ${
                    idx === 0
                      ? 'border-[#FACC15]/50 shadow-sm'
                      : 'border-black/8 dark:border-white/8'
                  }`}
                >
                  <MedalIllustrationSvg tier={tier} className="w-11 h-11 sm:w-14 sm:h-14" />
                  <span className="text-[11px] font-mono-num font-bold text-zinc-500 dark:text-zinc-400 mt-2">
                    #{idx + 1}
                  </span>
                  <p className="font-display font-bold text-xs sm:text-base text-[#14141F] dark:text-white truncate w-full mt-0.5">
                    {entry.displayName}
                  </p>
                  <p className="font-mono-num font-extrabold text-sm sm:text-lg text-[#7C5CFF] mt-1">
                    {entry.totalScore} pts
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {entry.gamesCount} match{entry.gamesCount === 1 ? '' : 'es'}
                  </p>
                </div>
              );
            })}
          </section>

          {/* Full Ranked List */}
          <section className="rounded-3xl bg-white dark:bg-[#171721] border border-black/8 dark:border-white/8 p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#FACC15]" />
                <h2 className="font-display font-bold text-base text-[#14141F] dark:text-white">
                  All Ranked Players
                </h2>
              </div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono-num">
                {leaderboard.length} player{leaderboard.length === 1 ? '' : 's'}
              </span>
            </div>

            <ol className="divide-y divide-black/6 dark:divide-white/6">
              {leaderboard.map((entry, idx) => (
                <li key={`${entry.displayName}-${idx}`} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-xl text-xs font-mono-num font-bold flex items-center justify-center shrink-0 ${
                        idx === 0
                          ? 'bg-[#FACC15] text-[#14141F]'
                          : idx === 1
                            ? 'bg-zinc-200 text-[#14141F]'
                            : idx === 2
                              ? 'bg-[#FF7A45] text-white'
                              : 'bg-black/6 dark:bg-white/8 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14141F] dark:text-white truncate">
                        {entry.displayName}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {entry.totalCorrect} correct · {entry.gamesCount} match{entry.gamesCount === 1 ? '' : 'es'}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-[#7C5CFF] shrink-0">
                    {entry.totalScore} pts
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
};

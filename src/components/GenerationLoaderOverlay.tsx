import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

export interface GenerationLoaderOverlayProps {
  open: boolean;
  variant: 'cbt' | 'flashcards' | 'game';
  title?: string;
  subtitle?: string;
}

const STAGE_MESSAGES: Record<GenerationLoaderOverlayProps['variant'], string[]> = {
  cbt: [
    'Selecting balanced CSC 103 exam questions...',
    'Shuffling answer options & checking topics...',
    'Calibrating timer & exam sheet layout...',
    'Almost ready — launching your CBT arena...',
  ],
  flashcards: [
    'Reading CSC 103 course notes & topics...',
    'Crafting crisp question & answer flashcards...',
    'Checking duplicates & verifying explanations...',
    'Saving fresh flashcards to your Study Deck...',
  ],
  game: [
    'Shuffling multiplayer CSC 103 flashcard deck...',
    'Assigning opening questioner & turn order...',
    'Syncing live game state to all players...',
  ],
};

const DEFAULT_TITLES: Record<GenerationLoaderOverlayProps['variant'], string> = {
  cbt: 'Preparing CBT Questions',
  flashcards: 'Generating Study Flashcards',
  game: 'Starting Flashcard Game',
};

export const GenerationLoaderOverlay: React.FC<GenerationLoaderOverlayProps> = ({
  open,
  variant,
  title,
  subtitle,
}) => {
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    if (!open) {
      setStageIdx(0);
      return;
    }
    const messages = STAGE_MESSAGES[variant];
    const id = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1) % messages.length);
    }, 1800);
    return () => window.clearInterval(id);
  }, [open, variant]);

  if (!open) return null;

  const accentGlow =
    variant === 'cbt'
      ? 'from-[#38BDF8]/30 via-[#7C5CFF]/25 to-[#22C55E]/20'
      : variant === 'flashcards'
        ? 'from-[#7C5CFF]/35 via-[#FF7A45]/25 to-[#FACC15]/20'
        : 'from-[#7C5CFF]/35 via-[#38BDF8]/25 to-[#FF7A45]/20';

  const activeMessage = subtitle || STAGE_MESSAGES[variant][stageIdx];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="generation-loader-overlay"
      className="fixed inset-0 z-[70] bg-[#090910]/80 backdrop-blur-md flex items-center justify-center p-5"
    >
      <div className="relative w-full max-w-sm rounded-3xl bg-white dark:bg-[#161622] border border-black/10 dark:border-white/12 p-7 sm:p-8 shadow-2xl overflow-hidden text-center animate-modal-pop">
        {/* Ambient radial highlight */}
        <div
          className={`pointer-events-none absolute -inset-12 bg-gradient-to-br ${accentGlow} blur-3xl opacity-70`}
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col items-center">
          {/* Animated Orbit + Shuffling Vector Flashcards Stage */}
          <div className="relative w-36 h-36 flex items-center justify-center mb-5">
            {/* Outer dashed orbital ring */}
            <svg
              viewBox="0 0 144 144"
              className="absolute inset-0 w-full h-full animate-orbit-slow"
              aria-hidden="true"
            >
              <circle
                cx="72"
                cy="72"
                r="62"
                fill="none"
                stroke="#7C5CFF"
                strokeOpacity="0.35"
                strokeWidth="2"
                strokeDasharray="10 8"
              />
              <circle cx="72" cy="10" r="5" fill="#FACC15" />
              <circle cx="134" cy="72" r="4" fill="#38BDF8" />
            </svg>

            {/* Inner reverse orbital ring */}
            <svg
              viewBox="0 0 144 144"
              className="absolute inset-0 w-full h-full animate-orbit-reverse"
              aria-hidden="true"
            >
              <circle
                cx="72"
                cy="72"
                r="47"
                fill="none"
                stroke="#38BDF8"
                strokeOpacity="0.3"
                strokeWidth="1.75"
                strokeDasharray="6 10"
              />
              <circle cx="25" cy="72" r="4" fill="#FF7A45" />
            </svg>

            {/* Animated 3-Card Shuffling Deck */}
            <div className="relative w-20 h-24 flex items-center justify-center">
              {/* Left shuffling coral card */}
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-[#FF9A62] to-[#FF5E3A] shadow-lg animate-shuffle-left opacity-90" />
              {/* Right shuffling sky card */}
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-[#56CCF2] to-[#2F80ED] shadow-lg animate-shuffle-right opacity-90" />
              {/* Center hero violet card */}
              <div className="relative w-full h-full rounded-2xl bg-gradient-to-br from-[#9B7CFF] to-[#6541F5] border border-white/30 shadow-xl p-3 flex flex-col justify-between animate-shuffle-front">
                <div className="w-7 h-1.5 rounded-full bg-[#FACC15]" />
                <div className="space-y-1.5">
                  <div className="w-full h-1.5 rounded-full bg-white/90" />
                  <div className="w-3/4 h-1.5 rounded-full bg-white/65" />
                  <div className="w-1/2 h-1.5 rounded-full bg-white/45" />
                </div>
                <div className="self-end w-6 h-6 rounded-full bg-black/25 flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />
                </div>
              </div>
            </div>
          </div>

          <h2 className="font-display font-extrabold text-xl text-[#14141F] dark:text-white">
            {title || DEFAULT_TITLES[variant]}
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-1.5 min-h-[2.5rem] flex items-center justify-center">
            {activeMessage}
          </p>

          {/* Smooth Shimmer Progress Bar */}
          <div className="w-full h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden mt-4">
            <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#7C5CFF] via-[#38BDF8] to-[#FF7A45] animate-shimmer-bar" />
          </div>
        </div>
      </div>
    </div>
  );
};

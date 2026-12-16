import React, { useState } from 'react';
import { ArrowRight, BookOpen, Check, Download, Share, Sparkles, X } from 'lucide-react';
import {
  GoogleMarkSvg,
  InstallAppPhoneSvg,
  MultiplayerArenaChoiceSvg,
  PersonalStudyDeckSvg,
} from './Illustrations';

// ============================================================================
// 1. HOME "FLASHCARD GAME" CHOICE POPUP (2 VECTOR GRAPHICS CARDS)
// ============================================================================
interface FlashcardChoiceModalProps {
  open: boolean;
  onClose: () => void;
  onStudyPersonally: () => void;
  onPlayMultiplayer: () => void;
}

export const FlashcardChoiceModal: React.FC<FlashcardChoiceModalProps> = ({
  open,
  onClose,
  onStudyPersonally,
  onPlayMultiplayer,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="flashcard-choice-title"
      data-testid="flashcard-choice-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/12 p-5 sm:p-7 shadow-2xl animate-modal-pop overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ambient corner glow */}
        <div
          className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-[#7C5CFF]/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-20 -left-20 w-52 h-52 rounded-full bg-[#38BDF8]/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <p className="text-xs font-semibold text-[#7C5CFF]">Choose Your Mode</p>
              <h2
                id="flashcard-choice-title"
                className="font-display font-extrabold text-xl sm:text-2xl text-[#14141F] dark:text-white mt-0.5"
              >
                How would you like to study?
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close popup"
              className="w-9 h-9 rounded-xl bg-black/6 dark:bg-white/10 hover:bg-black/12 dark:hover:bg-white/15 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Card 1: Study Personally with Flashcards -> Study Deck */}
            <button
              type="button"
              data-testid="choice-study-personally"
              onClick={onStudyPersonally}
              className="group rounded-3xl bg-[#F6F6FC] dark:bg-[#101018] border border-black/8 dark:border-white/10 hover:border-[#38BDF8]/70 p-5 flex flex-col items-center text-center gap-3 transition-all cursor-pointer"
            >
              <PersonalStudyDeckSvg className="w-28 h-24 transition-transform duration-300 group-hover:scale-105 group-hover:-translate-y-1" />
              <div className="space-y-1">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#14141F] dark:text-white group-hover:text-[#38BDF8] transition-colors leading-snug">
                  Study Personally with Flashcards
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Flip solo topic decks, save offline & generate cards
                </p>
              </div>
              <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8]">
                <span>Open Study Deck</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>

            {/* Card 2: Play or Join a Flashcard Game -> Multiplayer Game */}
            <button
              type="button"
              data-testid="choice-play-multiplayer"
              onClick={onPlayMultiplayer}
              className="group rounded-3xl bg-[#F6F6FC] dark:bg-[#101018] border border-black/8 dark:border-white/10 hover:border-[#7C5CFF]/70 p-5 flex flex-col items-center text-center gap-3 transition-all cursor-pointer"
            >
              <MultiplayerArenaChoiceSvg className="w-28 h-24 transition-transform duration-300 group-hover:scale-105 group-hover:-translate-y-1" />
              <div className="space-y-1">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#14141F] dark:text-white group-hover:text-[#7C5CFF] transition-colors leading-snug">
                  Play or Join a Flashcard Game
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Host a live match or join classmates with a game code
                </p>
              </div>
              <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#7C5CFF]">
                <span>Enter Game Arena</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. FIRST-VISIT GOOGLE SIGN-IN WELCOME POPUP (VECTOR + 3D FLOATING ANIMATION)
// ============================================================================
interface WelcomeSignInModalProps {
  open: boolean;
  isOnline: boolean;
  onSignIn: () => Promise<void>;
  onClose: () => void;
}

export const WelcomeSignInModal: React.FC<WelcomeSignInModalProps> = ({
  open,
  isOnline,
  onSignIn,
  onClose,
}) => {
  const [signingIn, setSigningIn] = useState(false);

  if (!open) return null;

  const handleGoogleClick = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
      onClose();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-signin-title"
      data-testid="welcome-signin-modal"
      className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-[#161622] border border-black/10 dark:border-white/12 p-6 sm:p-8 shadow-2xl overflow-hidden animate-modal-pop text-center">
        {/* Vibrant background glows */}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-gradient-to-tr from-[#7C5CFF]/30 via-[#38BDF8]/25 to-[#FF7A45]/25 blur-3xl"
          aria-hidden="true"
        />

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close welcome popup"
          data-testid="welcome-signin-close"
          className="absolute top-4 right-4 z-20 w-9 h-9 rounded-xl bg-black/6 dark:bg-white/10 hover:bg-black/12 dark:hover:bg-white/18 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative z-10 flex flex-col items-center">
          {/* 3D Animated Floating Study Card Stage */}
          <div className="relative w-48 h-40 flex items-center justify-center mb-3 card-perspective">
            {/* Orbital halo */}
            <svg
              viewBox="0 0 180 150"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              <ellipse
                cx="90"
                cy="128"
                rx="56"
                ry="11"
                fill="#7C5CFF"
                fillOpacity="0.22"
              />
              <ellipse
                cx="90"
                cy="74"
                rx="78"
                ry="42"
                fill="none"
                stroke="#7C5CFF"
                strokeOpacity="0.32"
                strokeWidth="1.5"
                strokeDasharray="6 8"
                transform="rotate(-14 90 74)"
              />
              <circle cx="26" cy="48" r="4.5" fill="#FACC15" className="animate-celebrate" />
              <circle cx="156" cy="94" r="4" fill="#38BDF8" className="animate-celebrate" />
              <path
                d="M152 30l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2 2-4.5z"
                fill="#FF7A45"
                className="animate-celebrate"
              />
            </svg>

            {/* 3D Floating Card Stack */}
            <div className="relative w-28 h-32 animate-float-3d">
              {/* Back Coral Layer */}
              <div
                className="absolute inset-0 rounded-2xl bg-gradient-to-br from-[#FF9A62] to-[#FF5E3A] opacity-90 shadow-lg"
                style={{ transform: 'translateZ(-18px) translateX(-14px) rotate(-12deg)' }}
              />
              {/* Back Sky Layer */}
              <div
                className="absolute inset-0 rounded-2xl bg-gradient-to-br from-[#56CCF2] to-[#2F80ED] opacity-90 shadow-lg"
                style={{ transform: 'translateZ(-10px) translateX(14px) rotate(11deg)' }}
              />
              {/* Hero 3D Front Card */}
              <div
                className="relative w-full h-full rounded-2xl bg-gradient-to-br from-[#8F70FF] via-[#7C5CFF] to-[#5633EB] border border-white/35 shadow-2xl p-3.5 flex flex-col justify-between text-left"
                style={{ transform: 'translateZ(14px)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-num text-[10px] font-bold text-[#FACC15] tracking-wider">
                    CSC 103
                  </span>
                  <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2 w-4/5 rounded-full bg-white/95" />
                  <div className="h-1.5 w-3/5 rounded-full bg-white/70" />
                  <div className="h-1.5 w-2/3 rounded-full bg-white/45" />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[9px] font-semibold text-white/90">Live Arena</span>
                  <span className="w-6 h-6 rounded-full bg-[#22C55E] flex items-center justify-center shadow">
                    <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <h2
            id="welcome-signin-title"
            className="font-display font-extrabold text-2xl text-[#14141F] dark:text-white leading-tight"
          >
            Welcome to CSC 103 Study!
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-2 max-w-xs">
            Sign in with Google to host live multiplayer games, track CBT progress, earn trophies, and sync across devices.
          </p>

          <div className="w-full space-y-2.5 mt-6">
            <button
              type="button"
              onClick={handleGoogleClick}
              disabled={!isOnline || signingIn}
              data-testid="welcome-google-signin-btn"
              className="w-full min-h-[50px] px-5 rounded-2xl bg-[#14141F] dark:bg-white hover:opacity-92 text-white dark:text-[#14141F] font-display font-bold text-sm sm:text-base inline-flex items-center justify-center gap-3 shadow-lg transition-all cursor-pointer disabled:opacity-50"
            >
              <GoogleMarkSvg className="w-5 h-5 shrink-0" />
              <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold text-zinc-500 dark:text-zinc-400 hover:text-[#14141F] dark:hover:text-white transition-colors cursor-pointer"
            >
              Continue without signing in
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. SIGNED-IN PWA INSTALL POPUP (SHOWN ON REFRESH UNLESS INSTALLED OR OPTED OUT)
// ============================================================================
interface InstallAppModalProps {
  open: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
  onDismissSession: () => void;
  onNeverAskAgain: () => void;
}

export const InstallAppModal: React.FC<InstallAppModalProps> = ({
  open,
  isInstallable,
  isIOS,
  onInstall,
  onDismissSession,
  onNeverAskAgain,
}) => {
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (!open) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await onInstall();
        if (accepted) {
          onDismissSession();
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowManualSteps(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-app-title"
      data-testid="install-app-modal"
      className="fixed inset-0 z-[55] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/12 p-6 sm:p-7 shadow-2xl overflow-hidden animate-modal-pop text-center">
        <div
          className="pointer-events-none absolute -top-20 right-0 w-52 h-52 rounded-full bg-[#22C55E]/18 blur-3xl"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={onDismissSession}
          aria-label="Close install prompt"
          className="absolute top-4 right-4 z-20 w-9 h-9 rounded-xl bg-black/6 dark:bg-white/10 hover:bg-black/12 dark:hover:bg-white/18 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative z-10 flex flex-col items-center">
          <InstallAppPhoneSvg className="w-28 h-28 mb-2" />

          <h2
            id="install-app-title"
            className="font-display font-extrabold text-xl sm:text-2xl text-[#14141F] dark:text-white"
          >
            Install CSC 103 Study App
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-1.5 max-w-xs">
            Launch instantly from your home screen with full-screen focus and offline flashcards & CBT practice.
          </p>

          {showManualSteps && (
            <div className="w-full mt-4 rounded-2xl bg-[#F6F6FC] dark:bg-[#101018] border border-black/8 dark:border-white/10 p-3.5 text-left text-xs text-zinc-600 dark:text-zinc-300 space-y-1.5">
              {isIOS ? (
                <>
                  <p className="font-semibold text-[#14141F] dark:text-white flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Install on iPhone / iPad:
                  </p>
                  <p>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</p>
                  <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[#14141F] dark:text-white">
                    Add to your device home screen:
                  </p>
                  <p>Open your browser menu (⋮) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
                </>
              )}
            </div>
          )}

          <div className="w-full space-y-2.5 mt-5">
            <button
              type="button"
              onClick={handleInstallClick}
              disabled={installing}
              data-testid="install-app-confirm-btn"
              className="w-full min-h-[48px] px-5 rounded-2xl bg-[#22C55E] hover:bg-[#16A34A] text-white font-display font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{installing ? 'Opening Installer...' : 'Install App'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onDismissSession}
                data-testid="install-app-later-btn"
                className="min-h-[42px] px-3 rounded-xl bg-black/5 dark:bg-white/8 hover:bg-black/10 dark:hover:bg-white/12 text-xs font-semibold text-[#14141F] dark:text-white cursor-pointer transition-colors"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={onNeverAskAgain}
                data-testid="install-app-optout-btn"
                className="min-h-[42px] px-3 rounded-xl bg-red-500/10 hover:bg-red-500/18 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer transition-colors"
              >
                Don&apos;t want to install
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. FLASHCARD "SEE MORE EXPLANATION" POPUP MODAL
// ============================================================================
interface FlashcardExplanationModalProps {
  open: boolean;
  answerText: string;
  explanation: string;
  sourceLabel?: string;
  onClose: () => void;
}

export const FlashcardExplanationModal: React.FC<FlashcardExplanationModalProps> = ({
  open,
  answerText,
  explanation,
  sourceLabel,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="flashcard-explanation-title"
      data-testid="flashcard-explanation-modal"
      className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-[#171721] border border-black/10 dark:border-white/12 p-5 sm:p-6 shadow-2xl animate-modal-pop max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-black/8 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="flashcard-explanation-title"
                className="font-display font-bold text-base sm:text-lg text-[#14141F] dark:text-white"
              >
                Detailed Explanation
              </h2>
              {sourceLabel && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {sourceLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close explanation"
            data-testid="explanation-modal-close"
            className="w-9 h-9 rounded-xl bg-black/6 dark:bg-white/10 hover:bg-black/12 dark:hover:bg-white/15 flex items-center justify-center text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto py-4 space-y-4">
          <div className="rounded-2xl bg-[#7C5CFF]/10 dark:bg-[#7C5CFF]/15 border border-[#7C5CFF]/25 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#7C5CFF] mb-1">
              Answer
            </p>
            <p className="font-display font-bold text-sm sm:text-base text-[#14141F] dark:text-white leading-snug">
              {answerText}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Why This Is Correct
            </p>
            <p className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed whitespace-pre-line">
              {explanation}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-black/8 dark:border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 rounded-xl bg-[#7C5CFF] hover:bg-[#6A48F5] text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';

export const CourseEmblemSvg: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
    <rect x="10" y="16" width="44" height="52" rx="12" fill="#FF7A45" transform="rotate(-10 32 42)" />
    <rect x="24" y="14" width="44" height="52" rx="12" fill="#38BDF8" transform="rotate(8 46 40)" />
    <rect x="18" y="12" width="44" height="54" rx="13" fill="#7C5CFF" />
    <rect x="26" y="22" width="18" height="5" rx="2.5" fill="#FACC15" />
    <rect x="26" y="32" width="28" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="26" y="40" width="22" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.65" />
    <circle cx="48" cy="54" r="7" fill="#14141F" fillOpacity="0.28" />
    <path d="M45 54l2 2 4-4" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

export const TopicIllustrationSvg: React.FC<{
  kind: string;
  className?: string;
}> = ({ kind, className = 'w-16 h-16' }) => {
  switch (kind) {
    case 'binary':
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#7C5CFF" fillOpacity="0.16" />
          <rect x="20" y="24" width="24" height="22" rx="8" fill="#7C5CFF" />
          <text x="32" y="40" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">1</text>
          <rect x="50" y="24" width="26" height="22" rx="8" fill="#38BDF8" />
          <text x="63" y="40" textAnchor="middle" fill="#0E0E13" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">0</text>
          <rect x="20" y="52" width="26" height="22" rx="8" fill="#FACC15" />
          <text x="33" y="68" textAnchor="middle" fill="#0E0E13" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">0</text>
          <rect x="52" y="52" width="24" height="22" rx="8" fill="#FF7A45" />
          <text x="64" y="68" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">1</text>
        </svg>
      );
    case 'logic':
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#FF7A45" fillOpacity="0.16" />
          <path d="M20 36h14M20 60h14M66 48h12" stroke="#FACC15" strokeWidth="4" strokeLinecap="round" />
          <path d="M34 28h16c10 0 18 9 18 20s-8 20-18 20H34V28z" fill="#FF7A45" />
          <circle cx="70" cy="48" r="5" fill="#7C5CFF" stroke="#FFFFFF" strokeWidth="2.5" />
        </svg>
      );
    case 'algorithm':
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#38BDF8" fillOpacity="0.16" />
          <rect x="33" y="20" width="30" height="14" rx="7" fill="#38BDF8" />
          <path d="M48 34v8" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="3" />
          <polygon points="48,42 66,54 48,66 30,54" fill="#FACC15" />
          <path d="M30 54h-8v18h14M66 54h8v18H60" stroke="#7C5CFF" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="36" y="66" width="24" height="12" rx="6" fill="#FF7A45" />
        </svg>
      );
    case 'cpu':
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#FACC15" fillOpacity="0.16" />
          <path d="M36 18v8M48 18v8M60 18v8M36 70v8M48 70v8M60 70v8M18 36h8M18 48h8M18 60h8M70 36h8M70 48h8M70 60h8" stroke="#38BDF8" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="26" y="26" width="44" height="44" rx="11" fill="#7C5CFF" />
          <rect x="35" y="35" width="26" height="26" rx="6" fill="#FACC15" />
          <circle cx="48" cy="48" r="5" fill="#14141F" />
        </svg>
      );
    case 'os':
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#A855F7" fillOpacity="0.16" />
          <rect x="22" y="24" width="52" height="14" rx="7" fill="#7C5CFF" />
          <rect x="22" y="42" width="52" height="14" rx="7" fill="#38BDF8" />
          <rect x="22" y="60" width="52" height="14" rx="7" fill="#FF7A45" />
          <circle cx="32" cy="31" r="3" fill="#FACC15" />
          <circle cx="32" cy="49" r="3" fill="#FFFFFF" />
          <circle cx="32" cy="67" r="3" fill="#FFFFFF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
          <rect x="10" y="14" width="76" height="68" rx="20" fill="#FB923C" fillOpacity="0.16" />
          <path d="M28 58L48 28L68 58L28 58Z" stroke="#38BDF8" strokeWidth="3.5" fill="none" strokeLinejoin="round" />
          <circle cx="48" cy="28" r="9" fill="#7C5CFF" />
          <circle cx="28" cy="58" r="9" fill="#FF7A45" />
          <circle cx="68" cy="58" r="9" fill="#FACC15" />
        </svg>
      );
  }
};

export const MedalIllustrationSvg: React.FC<{
  tier: 'gold' | 'silver' | 'bronze' | 'special';
  className?: string;
}> = ({ tier, className = 'w-12 h-12' }) => {
  const palette = {
    gold: { outer: '#FACC15', inner: '#F59E0B', ribbon: '#7C5CFF' },
    silver: { outer: '#E2E8F0', inner: '#94A3B8', ribbon: '#38BDF8' },
    bronze: { outer: '#FB923C', inner: '#C2410C', ribbon: '#FF7A45' },
    special: { outer: '#A78BFA', inner: '#7C5CFF', ribbon: '#FACC15' },
  }[tier];

  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M20 8h10l4 20H24L20 8z" fill={palette.ribbon} />
      <path d="M44 8H34l-4 20h10L44 8z" fill={palette.ribbon} fillOpacity="0.78" />
      <circle cx="32" cy="40" r="18" fill={palette.outer} />
      <circle cx="32" cy="40" r="13" fill={palette.inner} />
      <polygon
        points="32,31 34.8,36.8 41,37.7 36.5,42 37.6,48.2 32,45.2 26.4,48.2 27.5,42 23,37.7 29.2,36.8"
        fill="#FFFFFF"
      />
    </svg>
  );
};

export const EmptyStateSvg: React.FC<{
  variant: 'rooms' | 'cards' | 'cbt' | 'awards';
  className?: string;
}> = ({ variant, className = 'w-28 h-28' }) => {
  const accent =
    variant === 'rooms'
      ? '#7C5CFF'
      : variant === 'cards'
        ? '#FF7A45'
        : variant === 'cbt'
          ? '#38BDF8'
          : '#FACC15';

  return (
    <svg viewBox="0 0 140 120" className={className} aria-hidden="true">
      <ellipse cx="70" cy="102" rx="46" ry="8" fill={accent} fillOpacity="0.16" />
      <rect x="28" y="28" width="66" height="62" rx="16" fill="#232333" stroke={accent} strokeOpacity="0.35" strokeWidth="2" transform="rotate(-7 61 59)" />
      <rect x="44" y="20" width="68" height="64" rx="16" fill={accent} fillOpacity="0.92" />
      <rect x="56" y="36" width="30" height="7" rx="3.5" fill="#FFFFFF" />
      <rect x="56" y="49" width="44" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.72" />
      <rect x="56" y="61" width="34" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.5" />
    </svg>
  );
};

export const FlashcardGameCardSvg: React.FC<{ className?: string }> = ({ className = 'w-20 h-20' }) => (
  <svg viewBox="0 0 120 100" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="fg-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#9B7CFF" />
        <stop offset="100%" stopColor="#6541F5" />
      </linearGradient>
      <linearGradient id="fg-coral" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FF9766" />
        <stop offset="100%" stopColor="#FF6133" />
      </linearGradient>
    </defs>
    {/* Ambient glow disc */}
    <ellipse cx="60" cy="86" rx="40" ry="8" fill="#7C5CFF" fillOpacity="0.22" />
    {/* Back left coral card */}
    <rect x="16" y="22" width="48" height="58" rx="13" fill="url(#fg-coral)" transform="rotate(-14 40 51)" />
    {/* Back right sky card */}
    <rect x="56" y="22" width="48" height="58" rx="13" fill="#38BDF8" transform="rotate(14 80 51)" />
    {/* Front hero violet card */}
    <rect x="34" y="14" width="52" height="64" rx="14" fill="url(#fg-violet)" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.5" />
    {/* Card prompt bars */}
    <rect x="44" y="26" width="20" height="5" rx="2.5" fill="#FACC15" />
    <rect x="44" y="37" width="32" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="44" y="46" width="24" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.62" />
    {/* Lightning / multiplayer spark badge */}
    <circle cx="72" cy="64" r="12" fill="#14141F" fillOpacity="0.32" />
    <path d="M73 56l-6 9h5l-1 7 6-9h-5l1-7z" fill="#FACC15" />
    {/* Floating player spark nodes */}
    <circle cx="20" cy="24" r="4.5" fill="#FACC15" />
    <circle cx="101" cy="28" r="3.5" fill="#A78BFA" />
    <path d="M98 16l1.5 3.5L103 21l-3.5 1.5L98 26l-1.5-3.5L93 21l3.5-1.5L98 16z" fill="#FACC15" />
  </svg>
);

export const CbtPracticeCardSvg: React.FC<{ className?: string }> = ({ className = 'w-20 h-20' }) => (
  <svg viewBox="0 0 120 100" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="cbt-sky" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#56CCF2" />
        <stop offset="100%" stopColor="#2F80ED" />
      </linearGradient>
      <linearGradient id="cbt-panel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#26263A" />
        <stop offset="100%" stopColor="#181826" />
      </linearGradient>
    </defs>
    <ellipse cx="60" cy="87" rx="42" ry="7.5" fill="#38BDF8" fillOpacity="0.22" />
    {/* Exam sheet / tablet frame */}
    <rect x="18" y="14" width="76" height="66" rx="15" fill="url(#cbt-panel)" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
    {/* Top header strip */}
    <rect x="28" y="24" width="34" height="5.5" rx="2.75" fill="url(#cbt-sky)" />
    {/* Option A (selected emerald) */}
    <rect x="28" y="36" width="56" height="12" rx="6" fill="#22C55E" fillOpacity="0.2" stroke="#22C55E" strokeWidth="1.4" />
    <circle cx="36" cy="42" r="3.2" fill="#22C55E" />
    <rect x="44" y="40" width="28" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.9" />
    {/* Option B */}
    <rect x="28" y="52" width="56" height="10" rx="5" fill="#FFFFFF" fillOpacity="0.08" />
    <circle cx="36" cy="57" r="2.8" fill="#94A3B8" />
    <rect x="44" y="55" width="22" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.5" />
    {/* Option C */}
    <rect x="28" y="65" width="42" height="8" rx="4" fill="#FFFFFF" fillOpacity="0.06" />
    {/* Floating timer ring badge */}
    <circle cx="92" cy="30" r="15" fill="url(#cbt-sky)" />
    <circle cx="92" cy="30" r="10.5" fill="#14141F" fillOpacity="0.26" />
    <path d="M92 24v6l4 2.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {/* Check seal bottom-right */}
    <circle cx="90" cy="68" r="11" fill="#22C55E" />
    <path d="M85.5 68l3 3 6-6" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

export const SavedPracticeCardSvg: React.FC<{ className?: string }> = ({ className = 'w-28 h-16' }) => (
  <svg viewBox="0 0 180 84" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="sp-coral" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FF9A62" />
        <stop offset="100%" stopColor="#FF5E3A" />
      </linearGradient>
      <linearGradient id="sp-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#8F73FF" />
        <stop offset="100%" stopColor="#5D3DF0" />
      </linearGradient>
    </defs>
    {/* Ground shadow */}
    <ellipse cx="90" cy="74" rx="68" ry="7" fill="#FF7A45" fillOpacity="0.18" />
    {/* Left folder card */}
    <rect x="18" y="22" width="54" height="44" rx="12" fill="url(#sp-violet)" transform="rotate(-7 45 44)" />
    <rect x="28" y="32" width="22" height="4.5" rx="2.25" fill="#FACC15" transform="rotate(-7 39 34)" />
    <rect x="28" y="42" width="32" height="4" rx="2" fill="#FFFFFF" fillOpacity="0.8" transform="rotate(-7 44 44)" />
    {/* Right sky offline badge card */}
    <rect x="108" y="20" width="54" height="44" rx="12" fill="#38BDF8" transform="rotate(7 135 42)" />
    <path d="M135 32v14m0 0l-5-5m5 5l5-5" stroke="#0E0E13" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <rect x="125" y="51" width="20" height="3.5" rx="1.75" fill="#0E0E13" fillOpacity="0.65" />
    {/* Center hero bookmark deck */}
    <rect x="58" y="12" width="64" height="56" rx="14" fill="url(#sp-coral)" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.5" />
    {/* Ribbon bookmark */}
    <path d="M98 12h14v24l-7-5-7 5V12z" fill="#FACC15" />
    <rect x="68" y="28" width="22" height="5" rx="2.5" fill="#FFFFFF" />
    <rect x="68" y="38" width="40" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.85" />
    <rect x="68" y="48" width="30" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.58" />
    {/* Sparkle accent */}
    <path d="M46 10l1.6 3.8L51.4 15.4l-3.8 1.6L46 20.8l-1.6-3.8-3.8-1.6 3.8-1.6L46 10z" fill="#FACC15" />
    <circle cx="152" cy="14" r="3.5" fill="#FF7A45" />
  </svg>
);

export const ResumeGameDiceSvg: React.FC<{ className?: string }> = ({ className = 'w-20 h-20' }) => (
  <svg viewBox="0 0 112 112" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="dice-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#9B7CFF" />
        <stop offset="100%" stopColor="#6541F5" />
      </linearGradient>
      <linearGradient id="dice-coral" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FF9A62" />
        <stop offset="100%" stopColor="#FF5E3A" />
      </linearGradient>
    </defs>
    {/* Soft ambient base shadow */}
    <ellipse cx="56" cy="98" rx="38" ry="7.5" fill="#7C5CFF" fillOpacity="0.22" />
    {/* Secondary angled coral die behind */}
    <g transform="rotate(14 78 52)">
      <rect x="52" y="24" width="44" height="44" rx="12" fill="url(#dice-coral)" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.5" />
      <circle cx="65" cy="37" r="4" fill="#FFFFFF" />
      <circle cx="83" cy="37" r="4" fill="#FFFFFF" />
      <circle cx="74" cy="46" r="4" fill="#FACC15" />
      <circle cx="65" cy="55" r="4" fill="#FFFFFF" />
      <circle cx="83" cy="55" r="4" fill="#FFFFFF" />
    </g>
    {/* Primary hero violet die in front */}
    <g transform="rotate(-11 42 58)">
      <rect x="16" y="34" width="52" height="52" rx="14" fill="url(#dice-violet)" stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="1.8" />
      <circle cx="30" cy="48" r="4.5" fill="#FFFFFF" />
      <circle cx="54" cy="48" r="4.5" fill="#FFFFFF" />
      <circle cx="42" cy="60" r="4.8" fill="#FACC15" />
      <circle cx="30" cy="72" r="4.5" fill="#FFFFFF" />
      <circle cx="54" cy="72" r="4.5" fill="#FFFFFF" />
    </g>
    {/* Live sparkle accents */}
    <path d="M24 18l2 4.5L30.5 24.5 26 26.5 24 31l-2-4.5-4.5-2 4.5-2L24 18z" fill="#FACC15" />
    <circle cx="96" cy="82" r="4" fill="#38BDF8" />
  </svg>
);

export const PersonalStudyDeckSvg: React.FC<{ className?: string }> = ({ className = 'w-24 h-20' }) => (
  <svg viewBox="0 0 132 108" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="psd-sky" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#56CCF2" />
        <stop offset="100%" stopColor="#2F80ED" />
      </linearGradient>
      <linearGradient id="psd-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#9B7CFF" />
        <stop offset="100%" stopColor="#6541F5" />
      </linearGradient>
    </defs>
    <ellipse cx="66" cy="95" rx="44" ry="8" fill="#38BDF8" fillOpacity="0.22" />
    {/* Back study card */}
    <rect x="22" y="24" width="60" height="58" rx="14" fill="url(#psd-violet)" transform="rotate(-11 52 53)" />
    {/* Front active study card */}
    <rect x="38" y="16" width="64" height="64" rx="15" fill="url(#psd-sky)" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.6" />
    {/* Highlighted term bars */}
    <rect x="50" y="29" width="24" height="5.5" rx="2.75" fill="#FACC15" />
    <rect x="50" y="40" width="40" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="50" y="50" width="32" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.65" />
    {/* Check mastery badge */}
    <circle cx="96" cy="70" r="14" fill="#22C55E" stroke="#14141F" strokeOpacity="0.2" strokeWidth="2" />
    <path d="M90 70l4 4 8-8" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {/* Sparkles */}
    <path d="M24 18l1.8 4 4 1.8-4 1.8-1.8 4-1.8-4-4-1.8 4-1.8L24 18z" fill="#FACC15" />
    <circle cx="110" cy="24" r="4" fill="#A78BFA" />
  </svg>
);

export const MultiplayerArenaChoiceSvg: React.FC<{ className?: string }> = ({ className = 'w-24 h-20' }) => (
  <svg viewBox="0 0 132 108" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mac-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#A78BFA" />
        <stop offset="100%" stopColor="#6D4AFF" />
      </linearGradient>
      <linearGradient id="mac-coral" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FF9A62" />
        <stop offset="100%" stopColor="#FF5E3A" />
      </linearGradient>
    </defs>
    <ellipse cx="66" cy="95" rx="46" ry="8" fill="#7C5CFF" fillOpacity="0.24" />
    {/* Left player badge */}
    <circle cx="28" cy="54" r="15" fill="url(#mac-coral)" />
    <circle cx="28" cy="49" r="5" fill="#FFFFFF" />
    <path d="M19 63c2-4.5 16-4.5 18 0" fill="#FFFFFF" fillOpacity="0.9" />
    {/* Right player badge */}
    <circle cx="104" cy="54" r="15" fill="#38BDF8" />
    <circle cx="104" cy="49" r="5" fill="#0E0E14" />
    <path d="M95 63c2-4.5 16-4.5 18 0" fill="#0E0E14" fillOpacity="0.85" />
    {/* Center live flashcard arena card */}
    <rect x="40" y="14" width="52" height="68" rx="15" fill="url(#mac-violet)" stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="1.6" />
    <rect x="50" y="26" width="22" height="5" rx="2.5" fill="#FACC15" />
    <rect x="50" y="36" width="32" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.92" />
    <rect x="50" y="45" width="24" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.65" />
    {/* Lightning clash icon */}
    <circle cx="66" cy="65" r="12" fill="#14141F" fillOpacity="0.35" />
    <path d="M67.5 57l-6 9h5l-1 7 6-9h-5l1-7z" fill="#FACC15" />
    {/* Sparkle stars */}
    <path d="M104 18l1.8 4 4 1.8-4 1.8-1.8 4-1.8-4-4-1.8 4-1.8L104 18z" fill="#FACC15" />
    <circle cx="26" cy="24" r="3.5" fill="#FF7A45" />
  </svg>
);

export const InstallAppPhoneSvg: React.FC<{ className?: string }> = ({ className = 'w-28 h-28' }) => (
  <svg viewBox="0 0 128 128" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="iap-body" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#26263A" />
        <stop offset="100%" stopColor="#141422" />
      </linearGradient>
      <linearGradient id="iap-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#9B7CFF" />
        <stop offset="100%" stopColor="#6541F5" />
      </linearGradient>
    </defs>
    <ellipse cx="64" cy="114" rx="40" ry="7.5" fill="#7C5CFF" fillOpacity="0.24" />
    {/* Phone chassis */}
    <rect x="34" y="14" width="60" height="96" rx="16" fill="url(#iap-body)" stroke="#7C5CFF" strokeOpacity="0.5" strokeWidth="2" />
    {/* Top notch */}
    <rect x="52" y="21" width="24" height="4.5" rx="2.25" fill="#FFFFFF" fillOpacity="0.18" />
    {/* App icon tile inside phone */}
    <rect x="46" y="34" width="36" height="36" rx="10" fill="url(#iap-violet)" />
    <rect x="54" y="43" width="14" height="4" rx="2" fill="#FACC15" />
    <rect x="54" y="51" width="20" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.9" />
    <rect x="54" y="58" width="15" height="3.5" rx="1.75" fill="#FFFFFF" fillOpacity="0.65" />
    {/* Bottom app dock bars */}
    <rect x="45" y="79" width="38" height="7" rx="3.5" fill="#FFFFFF" fillOpacity="0.14" />
    <rect x="52" y="92" width="24" height="6" rx="3" fill="#22C55E" />
    {/* Floating emerald download seal */}
    <circle cx="96" cy="40" r="16" fill="#22C55E" />
    <path d="M96 32v13m0 0l-5-5m5 5l5-5M89 49h14" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {/* Accent sparks */}
    <path d="M22 36l1.8 4.2 4.2 1.8-4.2 1.8L22 48l-1.8-4.2L16 42l4.2-1.8L22 36z" fill="#FACC15" />
    <circle cx="106" cy="84" r="4" fill="#38BDF8" />
  </svg>
);

export const GoogleMarkSvg: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const WhatsAppIconSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12.03 2C6.51 2 2.02 6.48 2.02 12c0 1.96.57 3.79 1.55 5.34L2 22l4.82-1.52A9.94 9.94 0 0 0 12.03 22C17.55 22 22 17.52 22 12S17.55 2 12.03 2zm5.82 14.12c-.25.7-1.43 1.33-1.99 1.41-.51.07-1.15.1-1.86-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.37.79-.37.2 0 .39 0 .56.01.18.01.42-.07.66.5.25.59.84 2.05.91 2.2.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.26 1.64 2.04 1.13 1.01 2.08 1.32 2.38 1.47.3.15.47.12.64-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.49.22.57.35.07.12.07.72-.18 1.42z" />
  </svg>
);




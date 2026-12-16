export interface UserActivityCounts {
  gamesPlayed: number;
  cbtCompleted: number;
  cardsStudied: number;
}

export type MostUsedFeatureLabel =
  | 'Flashcard Game'
  | 'CBT Practice'
  | 'Study Deck'
  | 'New Member';

/**
 * Shortens long PDF filenames or course material titles so they always fit
 * comfortably inside a flashcard header without wrapping or overflowing.
 */
export function abbreviateSourceTitle(
  sourceDocument?: string | null,
  lectureRef?: string | null,
  maxLength = 24
): string {
  const raw = (sourceDocument || '').trim();
  const lec = (lectureRef || '').trim();

  // Extract a compact "Lec N" prefix when present
  const lecMatch =
    lec.match(/lecture\s*(\d+)/i) || raw.match(/lecture[_\s-]*(\d+)/i);
  const lecPrefix = lecMatch ? `Lec ${lecMatch[1]}` : '';

  if (!raw) {
    return lecPrefix || (lec ? truncateText(lec, maxLength) : 'CSC 103');
  }

  // Strip extension and common boilerplate prefixes
  let cleaned = raw
    .replace(/\.(pdf|txt|docx?|pptx?)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\bCSC\s*103\b/gi, '')
    .replace(/\bLecture\s*Note\s*\d*\b/gi, '')
    .replace(/\bLecture\s*\d+\b/gi, '')
    .replace(/\bBY\s+[A-Z]+\b/gi, '')
    .replace(/\biPhone\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Common CSC 103 abbreviations to keep titles crisp and recognizable
  const replacements: Array<[RegExp, string]> = [
    [/\bMeaning\s+History\s+and\s+Generations\s+of\s+Computers\b/i, 'History & Gen.'],
    [/\bProgram\s+Development\s+Tools\s+Flowcharts\s+and\s+Algorithms\b/i, 'Flowcharts & Algo.'],
    [/\bComputer\s+Software\s+OS\s+and\s+Application\s+Packages\b/i, 'Software & OS'],
    [/\bPersonal\s+Computers\s+as\s+Problem\s+Solving\s+Tools\b/i, 'PC Problem Solving'],
    [/\bComputer\s+Application\s+Areas\s+and\s+Technological\s+Trends\b/i, 'Apps & Tech Trends'],
    [/\bApplication\s+Areas\b/i, 'Apps'],
    [/\bTechnological\s+Trends\b/i, 'Tech Trends'],
    [/\bOperating\s+Systems?\b/gi, 'OS'],
    [/\bPersonal\s+Computers?\b/gi, 'PC'],
    [/\bGenerations?\b/gi, 'Gen.'],
    [/\bAlgorithms?\b/gi, 'Algo.'],
    [/\bIntroduction\s+to\b/gi, 'Intro'],
    [/\bComputer\s+Science\b/gi, 'CS'],
    [/\bDevelopment\b/gi, 'Dev.'],
    [/\bInformation\b/gi, 'Info'],
    [/\bManagement\b/gi, 'Mgmt.'],
  ];

  for (const [pattern, replacement] of replacements) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  const combined = lecPrefix
    ? cleaned
      ? `${lecPrefix} · ${cleaned}`
      : lecPrefix
    : cleaned || 'CSC 103';

  return truncateText(combined, maxLength);
}

/**
 * Truncates text cleanly on word boundaries when possible, adding an ellipsis.
 */
export function truncateText(text: string, maxLength: number): string {
  const clean = text.trim();
  if (clean.length <= maxLength) return clean;
  if (maxLength <= 3) return clean.slice(0, maxLength);
  const sliced = clean.slice(0, maxLength - 1).trimEnd();
  return `${sliced}…`;
}

/**
 * Determines which application feature a registered user uses most.
 */
export function computeMostUsedFeature(counts: UserActivityCounts): MostUsedFeatureLabel {
  const { gamesPlayed, cbtCompleted, cardsStudied } = counts;
  if (gamesPlayed <= 0 && cbtCompleted <= 0 && cardsStudied <= 0) {
    return 'New Member';
  }
  // Weight full multiplayer games & CBT exams slightly above individual card flips
  // so 1 completed CBT or Game reflects meaningful usage alongside multi-card study sessions
  const gameWeight = gamesPlayed * 4;
  const cbtWeight = cbtCompleted * 4;
  const studyWeight = cardsStudied;

  if (gameWeight >= cbtWeight && gameWeight >= studyWeight && gamesPlayed > 0) {
    return 'Flashcard Game';
  }
  if (cbtWeight >= gameWeight && cbtWeight >= studyWeight && cbtCompleted > 0) {
    return 'CBT Practice';
  }
  return 'Study Deck';
}

/**
 * Returns true if the user's last seen timestamp is within the active threshold (default 5 min).
 */
export function isUserActiveRecently(
  lastSeenAtIso: string | Date | null | undefined,
  nowMs = Date.now(),
  thresholdMs = 5 * 60 * 1000
): boolean {
  if (!lastSeenAtIso) return false;
  const ts = typeof lastSeenAtIso === 'string' ? Date.parse(lastSeenAtIso) : lastSeenAtIso.getTime();
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= thresholdMs && nowMs - ts >= -60_000;
}

/**
 * Formats a relative "last seen" label for the Admin Users table.
 */
export function formatRelativeLastSeen(
  lastSeenAtIso: string | null | undefined,
  nowMs = Date.now()
): string {
  if (!lastSeenAtIso) return 'Never';
  const ts = Date.parse(lastSeenAtIso);
  if (!Number.isFinite(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString();
}

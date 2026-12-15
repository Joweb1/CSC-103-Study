export interface SavedActiveMatch {
  code: string;
  name: string;
  participantKey: string;
  guestToken: string | null;
  isHost: boolean;
  hostDisplayName: string;
  savedAt: number;
}

const ACTIVE_MATCH_STORAGE_KEY = 'csc103_active_game';
const IN_GAME_SESSION_KEY = 'csc103_in_game_code';

export function saveActiveMatch(match: SavedActiveMatch): void {
  try {
    localStorage.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(match));
  } catch {
    // ignore storage quota / private mode errors
  }
}

export function loadSavedActiveMatch(): SavedActiveMatch | null {
  try {
    const raw = localStorage.getItem(ACTIVE_MATCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedActiveMatch>;
    if (!parsed || typeof parsed.code !== 'string' || typeof parsed.participantKey !== 'string') {
      return null;
    }
    return {
      code: parsed.code.trim().toUpperCase(),
      name: typeof parsed.name === 'string' ? parsed.name : 'CSC 103 Game',
      participantKey: parsed.participantKey,
      guestToken: typeof parsed.guestToken === 'string' ? parsed.guestToken : null,
      isHost: Boolean(parsed.isHost),
      hostDisplayName: typeof parsed.hostDisplayName === 'string' ? parsed.hostDisplayName : 'Host',
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearSavedActiveMatch(): void {
  try {
    localStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
    sessionStorage.removeItem(IN_GAME_SESSION_KEY);
  } catch {
    // ignore
  }
}

/**
 * Marks that the user is currently inside an active game screen in this tab,
 * so a page refresh automatically takes them right back into the game.
 */
export function markTabInActiveGame(code: string | null): void {
  try {
    if (code) {
      sessionStorage.setItem(IN_GAME_SESSION_KEY, code.trim().toUpperCase());
    } else {
      sessionStorage.removeItem(IN_GAME_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function getTabActiveGameCode(): string | null {
  try {
    return sessionStorage.getItem(IN_GAME_SESSION_KEY);
  } catch {
    return null;
  }
}

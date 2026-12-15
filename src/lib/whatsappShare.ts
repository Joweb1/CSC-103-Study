/**
 * Build a reliable WhatsApp share link that works across mobile apps,
 * desktop browsers, WhatsApp Web, and embedded preview iframes.
 */
export function buildWhatsAppShareUrl(message: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}

const PUBLIC_SHARED_URL = 'https://csc-103-study.onrender.com';

/**
 * Returns the canonical public shareable origin for links shared externally.
 * Converts localhost or dev-only preview hosts to the public shared URL so
 * WhatsApp link previews and classmates' devices can open the link cleanly.
 */
export function getShareBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (
      origin.includes('localhost') ||
      origin.includes('127.0.0.1') ||
      origin.includes('ais-dev-')
    ) {
      return PUBLIC_SHARED_URL;
    }
    return origin;
  }
  return PUBLIC_SHARED_URL;
}

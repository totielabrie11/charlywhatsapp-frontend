/**
 * Shared utilities for WhatsApp contact (vCard) messages.
 * Kept separate from ContactCard.tsx so non-component exports
 * don't trigger Vite Fast Refresh warnings.
 */

export interface ParsedContact {
  fullName:     string | null;
  firstName:    string | null;
  lastName:     string | null;
  organization: string | null;
  title:        string | null;
  phones:       { number: string; type: string }[];
  emails:       { address: string; type: string }[];
  addresses:    { type: string; street?: string; city?: string; state?: string; postalCode?: string; country?: string }[];
  websites:     string[];
  notes:        string | null;
  vcardRaw:     string;
}

/** Parse the JSON stored in messages.mediaData for contact messages. */
export function parseContactData(mediaData: string | null | undefined): ParsedContact[] {
  if (!mediaData) return [];
  try {
    const parsed = JSON.parse(mediaData);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch { return []; }
}

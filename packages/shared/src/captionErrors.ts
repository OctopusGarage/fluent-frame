// Stable messages cross the native messaging boundary and are also shown in the queue.
export const captionErrors = {
  verification: "YouTube requires verification for subtitle downloads. Check English CC in the player.",
  limited: "YouTube is rate-limiting subtitle downloads. Try again later.",
  rejected: "YouTube rejected the request. Check for a yt-dlp update and retry.",
  missing: "No English subtitles were downloaded. Check English CC in the player.",
  unreadable: "The downloaded subtitles are unreadable. Try updating yt-dlp.",
  timedOut: "Timed out while downloading captions",
  failed: "Subtitle download failed. Check your connection and retry.",
} as const;

export function canUsePlayerCaptions(message: string) {
  return Object.values<string>(captionErrors).includes(message) ||
    message === "No matching SRT or VTT captions found" ||
    message === "YouTube requires sign-in. Try the captions in the YouTube player.";
}

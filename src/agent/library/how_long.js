// SPDX-License-Identifier: CC0-1.0
// How long something took or lasts, and how long ago it was, in the words a person would use.

/** "a minute", "20 minutes", "an hour", "6 hours", "a day", "2 days". */
export const howLong = ms => {
    const seconds = Math.round(ms / 1000);
    if (seconds < 90) return 'a minute';
    if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
    if (seconds < 5400) return 'an hour';
    if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
    return seconds < 129600 ? 'a day' : `${Math.round(seconds / 86400)} days`;
};

/** "just now", or how long ago. */
export const ago = ms => (Math.round(ms / 1000) < 30 ? 'just now' : `${howLong(ms)} ago`);

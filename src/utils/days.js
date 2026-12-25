// SPDX-License-Identifier: CC0-1.0
// Days as people count them: a new one begins at midnight where the bot runs.
export const DAY_MS = 86_400_000;

/** A number for the day a moment falls on; the next day's is one more. */
export const dayOf = at => Math.floor((at - new Date(at).getTimezoneOffset() * 60_000) / DAY_MS);

/** The date there, as "2026-01-05". */
export const dateOf = at => new Date(dayOf(at) * DAY_MS).toISOString().slice(0, 10);

/** "today", "yesterday" or "5 days ago" */
export function daysAgo(at, now = Date.now()) {
    const days = dayOf(now) - dayOf(at);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

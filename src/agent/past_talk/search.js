// SPDX-License-Identifier: CC0-1.0
// Finds the turns of old talk that a few words are about. Pure: turns in, turns out.
//
// Each turn is scored as search engines score a page (BM25): a word counts for more the fewer turns have it, a second
// time in a turn for less than the first, and a long turn for less than a short one with the same words. No model and no
// embeddings: it costs nothing, works offline, and finds the names and numbers people ask about by the letter.
const K1 = 1.2, B = 0.75;

// Words that say how something is asked, not what about.
const ASKING = new Set(('a about an and any are as at be been but by can could did do does for from had has have he her him his how i if in is it its me my of on or our '
    + 'said say she so tell that the their them then there they this to told us was we were what when where which who why will with would you your').split(' '));
const COMMON_FROM = 20; // turns: with fewer, a word most of them have may still be the one that counts

// Chinese, Japanese and Korean are written without spaces: every two letters beside each other are a word there.
const RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[\p{L}\p{N}]+/gu;
const PAIRED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** The words of a text as they are matched: lower case, a plural as its singular, single letters left out. */
export function words(text) {
    const out = [];
    for (const [run] of String(text).toLowerCase().normalize('NFKC').matchAll(RUN)) {
        if (PAIRED.test(run)) {
            const letters = [...run];
            if (letters.length === 1) out.push(run);
            for (let i = 1; i < letters.length; i++) out.push(letters[i - 1] + letters[i]);
        }
        else if (/^\d+$/.test(run)) out.push(run);
        else if (run.length > 1) out.push(run.length > 3 && /[^s]s$/.test(run) ? run.slice(0, -1) : run);
    }
    return out;
}

/**
 * The turns made ready to search.
 * @param {string[]} texts
 * @returns {{turns: {counts: Map<string, number>, length: number}[], having: Map<string, number>, length: number}}
 */
export function indexOf(texts) {
    const having = new Map();
    let total = 0;
    const turns = texts.map(text => {
        const counts = new Map(), all = words(text);
        for (const word of all) counts.set(word, (counts.get(word) ?? 0) + 1);
        for (const word of counts.keys()) having.set(word, (having.get(word) ?? 0) + 1);
        total += all.length;
        return { counts, length: all.length };
    });
    return { turns, having, length: total / (texts.length || 1) };
}

/**
 * The turns a question is about, the best first.
 *
 * A turn has to have two of the words asked for when there are three or more, and one that isn't in most turns: "where
 * is the nether portal" is not answered by everything that says "nether". What scores under half of the best is left out.
 * @param {object} index - from indexOf
 * @param {string} question
 * @param {number} [most]
 * @returns {number[]} which turns, as their place in the list the index was made from
 */
export function find(index, question, most = 5) {
    const all = [...new Set(words(question))], about = all.filter(word => !ASKING.has(word));
    const asked = about.length ? about : all, turns = index.turns.length;
    const isCommon = word => turns >= COMMON_FROM && (index.having.get(word) ?? 0) > turns / 2;
    const least = asked.length >= 3 ? 2 : 1;
    const scored = [];
    index.turns.forEach(({ counts, length }, at) => {
        const found = asked.filter(word => counts.has(word));
        if (found.length < least || found.every(isCommon)) return;
        const score = found.reduce((sum, word) => {
            const having = index.having.get(word), times = counts.get(word);
            return sum + Math.log(1 + (turns - having + 0.5) / (having + 0.5)) * times * (K1 + 1) / (times + K1 * (1 - B + B * length / index.length));
        }, 0);
        scored.push({ at, score });
    });
    scored.sort((a, b) => b.score - a.score || b.at - a.at); // of two as good, the newer
    return scored.filter(({ score }) => score >= scored[0].score / 2).slice(0, most).map(({ at }) => at);
}

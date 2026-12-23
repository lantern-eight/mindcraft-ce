// SPDX-License-Identifier: CC0-1.0
// A block's name and properties in Java Edition's words, for code that goes by name alone and is handed no game data.
//
// Another edition names some of the same blocks differently (Bedrock Edition's `wooden_door` is Java's `oak_door`)
// and describes their states with other properties. It hands a translation to `translateNamesWith` when its bot
// logs in. A name or state the translation doesn't know is taken as it is, which is every one a Java bot meets.
let toJava = null;

/**
 * Sets the translation into Java's names, or removes it with null. One bot runs per process, and it plays
 * one edition, so there is one translation at a time.
 * @param {((name: string, state?: object|null) => {name: string, state: object|null}|null)|null} translate
 *   gives the Java name (and, when a state is passed, the Java properties) or null when it has none
 */
export function translateNamesWith(translate) {
    toJava = translate;
}

/** A block's name in Java's words. */
export const javaName = name => (name && toJava?.(name)?.name) || name;

/** A block's name and its properties by name, both in Java's words. */
export const javaBlock = (name, state) => (name && toJava?.(name, state)) || { name, state };

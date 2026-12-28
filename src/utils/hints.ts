/**
 * Pure label logic: no DOM, no Obsidian. Tested in test/hints.test.ts.
 */

/**
 * Give `count` labels that are unique and prefix-free (no label is the start of another one).
 *
 * Labels are as short as possible. When one letter is not enough, the first letters of the
 * alphabet become prefixes of longer labels, and so on: two letters, then three.
 *
 * @param alphabet - Letters which used to produce hints
 * @param count - Count of needed labels
 */
export function getLinkHintLetters(alphabet: string, count: number): string[] {
    const letters = Array.from(new Set(alphabet.toUpperCase()));
    if (letters.length < 2) return letters.slice(0, count);

    const done: string[] = [];
    let level = letters;
    while (done.length + level.length < count) {
        // Each label used as a prefix gives up its own place and adds one label per letter
        const missing = count - done.length - level.length;
        const prefixCount = Math.min(Math.ceil(missing / (letters.length - 1)), level.length);
        done.push(...level.slice(prefixCount));
        level = level.slice(0, prefixCount)
            .reduce<string[]>((all, prefix) => all.concat(letters.map(letter => prefix + letter)), []);
    }

    return done.concat(level).slice(0, count);
}

/** Set the labels of all hints, in order. Hints that can not get a label are left out. */
export function assignLetters<T extends { letter: string }>(hints: T[], alphabet: string): T[] {
    const letters = getLinkHintLetters(alphabet, hints.length);
    return hints.filter((hint, i) => {
        hint.letter = letters[i];
        return !!hint.letter;
    });
}

/** Hints that are still possible after the user typed `typed`. One hint with that exact label is a match. */
export function matchTyped<T extends { letter: string }>(hints: T[], typed: string): { match?: T, rest: T[] } {
    const rest = typed ? hints.filter(hint => hint.letter.startsWith(typed.toUpperCase())) : hints;
    return { match: rest.find(hint => hint.letter === typed.toUpperCase()), rest };
}

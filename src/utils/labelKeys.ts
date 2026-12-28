/**
 * Decides what each key does while labels show, and just after they close.
 * Pure logic: no DOM, no Obsidian. Tested in test/labelKeys.test.mjs.
 *
 * A key meant for a label must never get into a note. When the labels close, the next key would go
 * to the editor, so for a short time the keys that write text are dropped.
 */
import type {LinkHintBase} from "../../types";

/** After a jump: an extra key, pressed before the user can see the result (ms) */
export const GRACE_AFTER_JUMP = 250;
/** After a wrong key: the user is still typing the rest of the label (ms) */
export const GRACE_AFTER_WRONG_KEY = 700;

export interface KeyPress {
    key: string;
    repeat: boolean;
    shiftKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
    /** When the key was pressed, not when the app got to it: a busy app gets keys late */
    time: number;
}

export type KeyAction<T> =
    /** Not our key: leave it to the app */
    | { type: 'pass' }
    /** Our key, nothing to do: the note must not get it */
    | { type: 'drop' }
    | { type: 'filter', typed: string }
    | { type: 'jump', hint: T, shiftKey: boolean }
    | { type: 'close' }
    /** The labels closed and the danger is over: stop listening and leave the key to the app */
    | { type: 'done' };

const MODIFIERS = ['Shift', 'Control', 'CapsLock', 'ScrollLock', 'GroupNext', 'Meta'];

export class LabelKeys<T extends Pick<LinkHintBase, 'letter'>> {
    private hints: T[];
    private typed = '';
    private shiftKey = false;
    private isOpen = true;
    private closingKey = '';
    private graceUntil = 0;

    constructor(hints: T[]) {
        this.hints = hints;
    }

    press(event: KeyPress): KeyAction<T> {
        if (MODIFIERS.includes(event.key)) return { type: 'pass' };
        return this.isOpen ? this.pressLabel(event) : this.pressAfterClose(event);
    }

    /** The labels are gone. Call it when the jump is complete, so that a slow jump does not use up the time. */
    close(closingKey: string, graceUntil: number) {
        this.isOpen = false;
        this.closingKey = closingKey;
        this.graceUntil = graceUntil;
    }

    private pressLabel(event: KeyPress): KeyAction<T> {
        // A key that is held down is one key, not the same letter many times
        if (event.repeat) return { type: 'drop' };

        this.typed += event.key.toUpperCase();
        this.shiftKey = this.shiftKey || event.shiftKey;

        const { match, rest } = matchTyped(this.hints, this.typed);
        if (match) return { type: 'jump', hint: match, shiftKey: this.shiftKey };
        return rest.length ? { type: 'filter', typed: this.typed } : { type: 'close' };
    }

    private pressAfterClose(event: KeyPress): KeyAction<T> {
        if (event.repeat && event.key === this.closingKey) return { type: 'drop' };
        if (event.time > this.graceUntil) return { type: 'done' };
        return writesText(event) ? { type: 'drop' } : { type: 'pass' };
    }
}

/** True for a key that writes a character. Shortcuts, Escape, arrows, Enter and Backspace do not count. */
export function writesText({ key, metaKey, ctrlKey }: Pick<KeyPress, 'key' | 'metaKey' | 'ctrlKey'>): boolean {
    return Array.from(key).length === 1 && !metaKey && !ctrlKey;
}

/** Hints that are still possible after the user typed `typed`. One hint with that exact label is a match. */
export function matchTyped<T extends { letter: string }>(hints: T[], typed: string): { match?: T, rest: T[] } {
    const rest = typed ? hints.filter(hint => hint.letter.startsWith(typed.toUpperCase())) : hints;
    return { match: rest.find(hint => hint.letter === typed.toUpperCase()), rest };
}

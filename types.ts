export type LinkHintType = 'internal' | 'external' | 'regex';

export interface LinkHintBase {
	letter: string;
	type: LinkHintType;
	linkText: string;
	linkElement?: HTMLElement;
}

export interface PreviewLinkHint extends LinkHintBase {
	linkElement: HTMLElement
	left: number;
	top: number;
}

/** A word in reading mode. There is no editor there, so the target is a range of the page. */
export interface TextHint extends LinkHintBase {
	range: Range;
}

export interface SourceLinkHint extends LinkHintBase {
	index: number
}

export class Settings {
	// Defaults as in Vimium extension for browsers
	letters: string = 'sadfjklewcmpgh';
	jumpToAnywhereRegex: string = '\\b\\w{3,}\\b';
	lightspeedCaseSensitive: boolean = false;
	jumpToLinkIfOneLinkOnly: boolean = true;
	lightspeedJumpToStartOfWord: boolean = true;
	lightspeedCharacterCount: number = 2;
}

export class Processor {
	letters: string;

	public init: () => any;
}

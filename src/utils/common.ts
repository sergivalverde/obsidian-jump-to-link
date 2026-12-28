import {Editor} from "codemirror";
import {SourceLinkHint} from "../../types";
import {getLinkHintLetters} from "./hints";
import {findMDLinks} from "./links";

/**
 * Get only visible content
 * @param cmEditor
 * @returns Letter offset and visible content as a string
 */
export function getVisibleLineText(cmEditor: Editor): { indOffset: number, strs: string } {
    const scrollInfo = cmEditor.getScrollInfo();
    const { line: from } = cmEditor.coordsChar({ left: 0, top: 0 }, 'page');
    const { line: to } = cmEditor.coordsChar({ left: scrollInfo.left, top: scrollInfo.top + scrollInfo.height})
    const indOffset = cmEditor.indexFromPos({ch:0, line: from})
    const strs = cmEditor.getRange({ch: 0, line: from}, {ch: 0, line: to + 1})

    return { indOffset, strs };
}

export function getMDHintLinks(content: string, offset: number, letters: string): SourceLinkHint[] {
    const linksWithIndex = findMDLinks(content, offset);
    const linkHintLetters = getLinkHintLetters(letters, linksWithIndex.length);

    const linksWithLetter: SourceLinkHint[] = [];
    linksWithIndex
        .forEach((linkHint, i) => {
            linksWithLetter.push({ letter: linkHintLetters[i], ...linkHint});
        });

    return linksWithLetter.filter(link => link.letter);
}

export function createWidgetElement(content: string, type: string) {
    const linkHintEl = activeDocument.createElement('div');
    linkHintEl.classList.add('jl');
    linkHintEl.classList.add('jl-'+type);
    linkHintEl.classList.add('popover');
    linkHintEl.innerHTML = content;
    return linkHintEl;
}

export function displaySourcePopovers(cmEditor: Editor, linkKeyMap: SourceLinkHint[]): HTMLElement[] {
    const elements: HTMLElement[] = [];
    const drawWidget = (cmEditor: Editor, linkHint: SourceLinkHint): HTMLElement => {
        const pos = cmEditor.posFromIndex(linkHint.index);
        const el = createWidgetElement(linkHint.letter, linkHint.type);
        // the fourth parameter is undocumented. it specifies where the widget should be place
        (cmEditor as any).addWidget(pos, el, false, 'over');
        return el;
    }

    linkKeyMap.forEach(x => elements.push(drawWidget(cmEditor, x)));
    return elements;
}


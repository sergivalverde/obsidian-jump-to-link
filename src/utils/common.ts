import {Editor} from "codemirror";
import {SourceLinkHint} from "../../types";
import {getLinkHintLetters} from "./hints";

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
    // expecting either [[Link]] or [[Link|Title]]
    const regExInternal = /\[\[(.+?)(\|.+?)?]]/g;
    // expecting [Title](../example.md)
    const regExMdInternal = /\[[^\[\]]+?\]\(((\.\.|\w|\d).+?)\)/g;
    // expecting [Title](file://link), [Title](https://link) or any other [Jira-123](jira://bla-bla) link
    const regExExternal = /\[[^\[\]]+?\]\((.+?:\/\/.+?)\)/g;
    // expecting http://hogehoge or https://hogehoge
    const regExUrl = /( |\n|^)(https?:\/\/[^ \n]+)/g;

    type IndexedLink = { index: number, type: 'internal' | 'external', linkText: string }
    let indexes = new Set<number>()
    let linksWithIndex: IndexedLink[] = [];
    let regExResult;

    const addLinkToArray = (link: IndexedLink) => {
        if(indexes.has(link.index)) return
        indexes.add(link.index)
        linksWithIndex.push(link)
    }

    while(regExResult = regExInternal.exec(content)) {
        const linkText = regExResult[1]?.trim();
        addLinkToArray({ index: regExResult.index + offset, type: 'internal', linkText });
    }

    // External Link above internal, to prefer type external over interal in case of a dupe
    while(regExResult = regExExternal.exec(content)) {
        const linkText = regExResult[1];
        addLinkToArray({ index: regExResult.index + offset, type: 'external', linkText })
    }

    while(regExResult = regExMdInternal.exec(content)) {
        const linkText = regExResult[1];
        addLinkToArray({ index: regExResult.index + offset, type: 'internal', linkText });
    }

    while(regExResult = regExUrl.exec(content)) {
        const linkText = regExResult[2];
        addLinkToArray({ index: regExResult.index + offset + 1, type: 'external', linkText })
    }

    const linkHintLetters = getLinkHintLetters(letters, linksWithIndex.length);

    const linksWithLetter: SourceLinkHint[] = [];
    linksWithIndex
        .sort((x,y) => x.index - y.index)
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


import {LinkHintType, PreviewLinkHint, TextHint} from "../../types";
import {getLinkHintLetters} from "./hints";
import {isCoveredByOtherPane} from "./visible";

export function getPreviewLinkHints(previewViewEl: HTMLElement, letters: string ): PreviewLinkHint[] {
    const anchorEls = previewViewEl.querySelectorAll<HTMLAnchorElement>('a, .metadata-link-inner');
    const embedEls = previewViewEl.querySelectorAll('.internal-embed');

    const linkHints: PreviewLinkHint[] = [];
    anchorEls.forEach((anchorEl, _i) => {
        if (!isPreviewElOnScreen(previewViewEl, anchorEl)) {
            return
        }

        const linkType: LinkHintType = anchorEl.classList.contains('internal-link')
            ? 'internal'
            : 'external';

        const linkText = linkType === 'internal'
            ? anchorEl.dataset['href'] ?? anchorEl.href
            : anchorEl.href;

        let offsetParent = anchorEl.offsetParent as HTMLElement;
        let top = anchorEl.offsetTop;
        let left = anchorEl.offsetLeft;

        while (offsetParent) {
            if (offsetParent == previewViewEl) {
                offsetParent = undefined;
            } else {
                top += offsetParent.offsetTop;
                left += offsetParent.offsetLeft;
                offsetParent = offsetParent.offsetParent as HTMLElement;
            }
        }
        linkHints.push({
            linkElement: anchorEl,
            letter: '',
            linkText: linkText,
            type: linkType,
            top: top,
            left: left,
        });
    });

    embedEls.forEach((embedEl, _i) => {
        const linkText = embedEl.getAttribute('src');
        const linkEl = embedEl.querySelector('.markdown-embed-link') as HTMLElement;

        if (linkText && linkEl) {
            if (!isPreviewElOnScreen(previewViewEl, linkEl)) {
                return
            }

            let offsetParent = linkEl.offsetParent as HTMLElement;
            let top = linkEl.offsetTop;
            let left = linkEl.offsetLeft;

            while (offsetParent) {
                if (offsetParent == previewViewEl) {
                    offsetParent = undefined;
                } else {
                    top += offsetParent.offsetTop;
                    left += offsetParent.offsetLeft;
                    offsetParent = offsetParent.offsetParent as HTMLElement;
                }
            }

            linkHints.push({
                linkElement: linkEl,
                letter: '',
                linkText: linkText,
                type: 'internal',
                top: top,
                left: left,
            });
        }
    });

    const sortedLinkHints = linkHints.sort((a, b) => {
        if (a.top > b.top) {
            return 1;
        } else if (a.top === b.top) {
            if (a.left > b.left) {
                return 1;
            } else if (a.left === b.left) {
                return 0;
            } else {
                return -1;
            }
        } else {
            return -1;
        }
    });

    const linkHintLetters = getLinkHintLetters(letters, sortedLinkHints.length);

    sortedLinkHints.forEach((linkHint, i) => {
        linkHint.letter = linkHintLetters[i];
    });

    return sortedLinkHints;
}

/** True when the element shows inside the pane. Sizes on screen, so scroll, tables and nested blocks do not matter. */
export function isPreviewElOnScreen(parent: HTMLElement, el: HTMLElement) {
    const rect = el.getClientRects()[0];
    return !!rect && isRectOnScreen(parent, rect);
}

function isRectOnScreen(parent: HTMLElement, rect: DOMRect) {
    const pane = parent.getBoundingClientRect();
    const middle = (rect.top + rect.bottom) / 2;
    return middle >= pane.top && rect.top <= pane.bottom && rect.left >= pane.left - 1 && rect.left <= pane.right
        && !isCoveredByOtherPane(parent, rect.left + 1, middle);
}

/** The properties block (and its hidden source) and buttons are controls, not text to jump to */
const NOT_NOTE_TEXT = '.metadata-container, .frontmatter, button, style, script';

/** Find the words that match in the text of a note in reading mode */
export function getPreviewTextHints(previewViewEl: HTMLElement, regexp: string, caseSensitive: boolean): TextHint[] {
    const doc = previewViewEl.ownerDocument;
    const pane = previewViewEl.getBoundingClientRect();
    const hints: TextHint[] = [];
    const walker = doc.createTreeWalker(previewViewEl, NodeFilter.SHOW_TEXT);

    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement.closest(NOT_NOTE_TEXT)) continue;
        const whole = doc.createRange();
        whole.selectNodeContents(node);
        const box = whole.getBoundingClientRect();
        if (box.height === 0 || box.bottom < pane.top || box.top > pane.bottom) continue;

        const search = new RegExp(regexp, caseSensitive ? 'g' : 'ig');
        let result;
        while ((result = search.exec(node.textContent))) {
            if (result[0] === '') {
                search.lastIndex++;
                continue;
            }
            const range = doc.createRange();
            range.setStart(node, result.index);
            range.setEnd(node, result.index + result[0].length);
            const rect = range.getClientRects()[0];
            if (rect && isRectOnScreen(previewViewEl, rect)) {
                hints.push({ letter: '', type: 'regex', linkText: result[0], range });
            }
        }
    }

    return hints;
}

/** Draw labels over words. They go next to the text, not inside it: a change in the text would break the ranges. */
export function displayTextPopovers(previewViewEl: HTMLElement, hints: TextHint[]): HTMLElement[] {
    const elements = hints.map(hint => {
        const el = previewViewEl.createEl('span', { text: hint.letter, cls: ['jl', 'jl-' + hint.type, 'popover'] });
        el.style.top = '0px';
        el.style.left = '0px';
        return el;
    });
    if (!elements.length) return elements;

    const origin = elements[0].getBoundingClientRect();
    const rects = hints.map(hint => hint.range.getClientRects()[0]);
    elements.forEach((el, i) => {
        el.style.top = `${rects[i].top - origin.top - 4}px`;
        el.style.left = `${rects[i].left - origin.left}px`;
    });
    return elements;
}

export function displayPreviewPopovers(linkHints: PreviewLinkHint[]): HTMLElement[] {
    const linkHintHtmlElements: HTMLElement[] = []
    for (let linkHint of linkHints) {
        const popoverElement = linkHint.linkElement.createEl('span');
        linkHint.linkElement.style.position = 'relative'
        popoverElement.style.top = '0px';
        popoverElement.style.left = '0px';
        popoverElement.textContent = linkHint.letter;
        popoverElement.classList.add('jl');
        popoverElement.classList.add('jl-'+linkHint.type);
        popoverElement.classList.add('popover');
        linkHintHtmlElements.push(popoverElement)
    }
    return linkHintHtmlElements
}


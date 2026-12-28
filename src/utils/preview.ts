import {LinkHintType, PreviewLinkHint} from "../../types";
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
    const pane = parent.getBoundingClientRect();
    const rect = el.getClientRects()[0];
    if (!rect) return false;
    const middle = (rect.top + rect.bottom) / 2;
    return middle >= pane.top && rect.top <= pane.bottom && rect.left >= pane.left - 1 && rect.left <= pane.right
        && !isCoveredByOtherPane(parent, rect.left + 1, middle);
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


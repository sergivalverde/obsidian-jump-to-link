import {EditorView} from "@codemirror/view";

/** Text that CodeMirror has in the DOM. It goes past the screen: filter matches with isPositionVisible. */
export function getRenderedText(cmEditor: EditorView): { index: number, content: string } {
    const { from, to } = cmEditor.viewport;
    return { index: from, content: cmEditor.state.sliceDoc(from, to) };
}

/** True when a label at this position shows: on screen, and not inside folded or replaced text. */
export function isPositionVisible(cmEditor: EditorView, pos: number): boolean {
    const coords = cmEditor.coordsAtPos(pos);
    if (!coords) return false;

    const { top, bottom, left, right } = cmEditor.scrollDOM.getBoundingClientRect();
    const middle = (coords.top + coords.bottom) / 2;
    // A label sits at the top of its word, so a word cut by the bottom edge still has a label that shows
    if (middle < top || coords.top > bottom || coords.left < left || coords.left > right) return false;

    if (isCoveredByOtherPane(cmEditor.dom, coords.left, middle)) return false;

    // Inside replaced text (a hidden link target, a fold, a rendered table) there is no DOM of its own:
    // the position goes to the edge of the replacement and does not come back.
    const { node, offset } = cmEditor.domAtPos(pos);
    return cmEditor.posAtDOM(node, offset) === pos;
}

/** With stacked tabs, panes lie on top of each other */
export function isCoveredByOtherPane(el: HTMLElement, x: number, y: number): boolean {
    const top = el.ownerDocument.elementFromPoint(x, y)?.closest('.workspace-leaf');
    return !!top && top !== el.closest('.workspace-leaf');
}

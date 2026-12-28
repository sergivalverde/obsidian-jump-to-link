import {Processor, SourceLinkHint} from "../../types";
import {EditorView} from "@codemirror/view";
import {getMDHintLinks} from "../utils/common";
import {getRenderedText, isPositionVisible} from "../utils/visible";

export default class CM6LinkProcessor implements Processor {
    cmEditor: EditorView;
    letters: string;

    constructor(editor: EditorView, alphabet: string) {
        this.cmEditor = editor;
        this.letters = alphabet;
    }

    public init(): SourceLinkHint[] {
        const { index, content } = getRenderedText(this.cmEditor);
        return this.onlyVisible(getMDHintLinks(content, index, this.letters));
    }

    protected onlyVisible(hints: SourceLinkHint[]): SourceLinkHint[] {
        return hints.filter(hint => isPositionVisible(this.cmEditor, hint.index));
    }
}

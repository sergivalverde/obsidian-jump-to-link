import {Processor, SourceLinkHint} from "../../types";
import {Editor} from "codemirror";
import {getMDHintLinks, getVisibleLineText} from "../utils/common";

export default class LegacySourceLinkProcessor implements Processor {
    cmEditor: Editor;
    letters: string;

    constructor(editor: Editor, alphabet: string) {
        this.cmEditor = editor;
        this.letters = alphabet;
    }

    public init(): SourceLinkHint[] {
        const { cmEditor } = this;
        return this.getSourceLinkHints(cmEditor);
    }

    private getSourceLinkHints = (cmEditor: Editor): SourceLinkHint[] => {
        const { letters } = this;
        const { indOffset, strs } = getVisibleLineText(cmEditor);

        return getMDHintLinks(strs, indOffset, letters);
    }
}
import {PreviewLinkHint, SourceLinkHint} from "../../types";
import {EditorView} from "@codemirror/view";
import {getPreviewLinkHints} from "../utils/preview";
import CM6LinkProcessor from "./CM6LinkProcessor";

export default class LivePreviewLinkProcessor {
    view: HTMLElement;
    cmEditor: EditorView;
    alphabet: string;

    constructor(view: HTMLElement, editor: EditorView, alphabet: string) {
        this.view = view;
        this.cmEditor = editor
        this.alphabet = alphabet;
    }

    public init(): [PreviewLinkHint[], SourceLinkHint[]] {
        const { view, cmEditor, alphabet } = this
        const previewLinks = getPreviewLinkHints(view, alphabet);
        const sourceLinks = new CM6LinkProcessor(cmEditor, alphabet).init();
        return [previewLinks, sourceLinks];
    }
}

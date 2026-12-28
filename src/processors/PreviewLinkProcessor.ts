import {PreviewLinkHint} from "../../types";
import {getPreviewLinkHints} from "../utils/preview";

export default class PreviewLinkProcessor {
    view: HTMLElement;
    alphabet: string;

    constructor(view: HTMLElement, alphabet: string) {
        this.view = view;
        this.alphabet = alphabet;
    }

    public init(): PreviewLinkHint[] {
        const { view, alphabet } = this
        return getPreviewLinkHints(view, alphabet);
    }
}
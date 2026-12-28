import {
    Decoration,
    DecorationSet,
    EditorView,
    ViewUpdate,
} from "@codemirror/view";
import { MarkWidget } from "./MarkWidget";
import {SourceLinkHint} from "../../types";
import {matchTyped} from "../utils/labelKeys";

export class MarkPlugin {
    decorations: DecorationSet;
    links: SourceLinkHint[] = [];
    matchedEventKey: string | undefined = undefined;

    constructor(_view: EditorView) {
        this.links = [];
        this.matchedEventKey = undefined;
        this.decorations = Decoration.none
    }

    setLinks(links: SourceLinkHint[]) {
        this.links = links;
        this.matchedEventKey = undefined;
        this.buildDecorations();
    }

    clean() {
        this.links = [];
        this.matchedEventKey = undefined;
        this.decorations = Decoration.none;
    }

    /** Keep only the labels that start with what the user typed */
    filterWithPrefix(typed: string) {
        this.links = matchTyped(this.links, typed).rest;
        this.matchedEventKey = typed;
        this.buildDecorations();
    }

    get visible() {
        return this.links.length > 0;
    }

    private buildDecorations() {
        if (this.links.length === 0) {
            this.decorations = Decoration.none;
            return;
        }

        const sortedLinks = [...this.links].sort((a, b) => a.index - b.index);
        const widgets = sortedLinks.map((x) =>
            Decoration.widget({
                widget: new MarkWidget(x.letter, x.type, this.matchedEventKey),
                side: 1,
            }).range(x.index)
        );

        this.decorations = Decoration.set(widgets, true);
    }

    update(update: ViewUpdate) {
        if (this.links.length === 0) return;
        // The note can change below the labels (sync, or the same note in another pane)
        if (update.docChanged) {
            this.links.forEach(link => { link.index = update.changes.mapPos(link.index); });
        }
        this.buildDecorations();
    }
}


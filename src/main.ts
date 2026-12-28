import {App, MarkdownView, Plugin, PluginSettingTab, Setting, View, WorkspaceLeaf, editorLivePreviewField} from 'obsidian';
import {Editor} from 'codemirror';
import {EditorSelection} from "@codemirror/state";
import {EditorView, ViewPlugin} from "@codemirror/view";
import {LinkHintBase, PreviewLinkHint, Settings, SourceLinkHint, TextHint} from 'types';
import {MarkPlugin} from "./cm6-widget/MarkPlugin";
import {displaySourcePopovers} from "./utils/common";
import {assignLetters} from "./utils/hints";
import {GRACE_AFTER_JUMP, GRACE_AFTER_WRONG_KEY, KeyPress, LabelKeys, writesText} from "./utils/labelKeys";
import {displayPreviewPopovers, displayTextPopovers, getPreviewTextHints} from "./utils/preview";

import CM6LinkProcessor from "./processors/CM6LinkProcessor";
import CM6RegexProcessor from "./processors/CM6RegexProcessor";
import LegacyRegexpProcessor from "./processors/LegacyRegexpProcessor";
import LegacySourceLinkProcessor from "./processors/LegacySourceLinkProcessor";
import PreviewLinkProcessor from "./processors/PreviewLinkProcessor";
import LivePreviewLinkProcessor from './processors/LivePreviewLinkProcessor';

enum VIEW_MODE {
    SOURCE,
    PREVIEW,
    LEGACY,
    LIVE_PREVIEW
}

interface CursorState {
    vimMode?: string;
    anchor?: number;
    editor?: Editor;
}

/** A markdown pane that shows on screen while labels are active */
interface Pane {
    view: MarkdownView;
    leaf: WorkspaceLeaf;
    mode: VIEW_MODE;
    cmEditor?: Editor | EditorView;
}

interface PaneHints {
    pane: Pane;
    /** Drawn as elements over rendered links (reading mode, and rendered blocks in live preview) */
    previewHints: PreviewLinkHint[];
    /** Drawn inside the editor */
    sourceHints: SourceLinkHint[];
    /** Drawn over the words of a note in reading mode */
    textHints: TextHint[];
}

/** Each window counts time from its own start: use one clock for all */
const now = () => performance.timeOrigin + performance.now();

function toKeyPress(event: KeyboardEvent): KeyPress {
    const { key, repeat, shiftKey, metaKey, ctrlKey, timeStamp } = event;
    const { timeOrigin } = (event.view ?? window).performance;
    return { key, repeat, shiftKey, metaKey, ctrlKey, time: timeOrigin + timeStamp };
}

export default class JumpToLink extends Plugin {
    isLinkHintActive: boolean = false;
    settings: Settings;
    markViewPlugin: ViewPlugin<any>
    currentCursor: CursorState = {};
    cursorBeforeJump: CursorState = {};
    /** All panes on screen. The active pane is first, so that it gets the shortest labels. */
    panes: Pane[] = [];
    activePane: Pane | undefined;

    /** Labels drawn as elements, by label. Labels inside CM6 editors belong to MarkPlugin. */
    private popovers: { letter: string, el: HTMLElement }[] = [];
    private stopListening: (() => void) | undefined;

    async onload() {
        this.settings = await this.loadData() || new Settings();

        this.addSettingTab(new SettingTab(this.app, this));

        const markViewPlugin = this.markViewPlugin = ViewPlugin.fromClass(MarkPlugin, {
            decorations: v => v.decorations
        });
        this.registerEditorExtension([markViewPlugin])

        this.watchForSelectionChange();

        this.addCommand({
            id: 'activate-jump-to-link',
            name: 'Jump to Link',
            callback: this.action.bind(this, 'link'),
            hotkeys: [{modifiers: ['Ctrl'], key: `'`}],
        });

        this.addCommand({
            id: "activate-jump-to-anywhere",
            name: "Jump to Anywhere Regex",
            callback: this.action.bind(this, 'regexp'),
            hotkeys: [{modifiers: ["Ctrl"], key: ";"}],
        });

        this.addCommand({
            id: "activate-lightspeed-jump",
            name: "Lightspeed Jump",
            callback: this.action.bind(this, 'lightspeed'),
            hotkeys: [],
        });
    }

    onunload() {
        this.cancel();
        console.log('unloading jump to links plugin');
    }

    action(type: 'link' | 'regexp' | 'lightspeed') {
        if (this.isLinkHintActive) {
            return;
        }

        this.cancel();
        this.cursorBeforeJump = this.currentCursor;
        this.findPanes();

        switch (type) {
            case "link":
                this.handleJumpToLink();
                return;
            case "regexp":
                this.handleJumpToRegex();
                return;
            case "lightspeed":
                this.handleLightspeedJump();
                return;
        }
    }

    /** Find the markdown panes that show on screen, also in popout windows. Hidden tabs and collapsed sidebars are out. */
    findPanes() {
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        this.panes = [];
        this.activePane = undefined;

        this.app.workspace.iterateAllLeaves(leaf => {
            const { view } = leaf;
            if (!(view instanceof MarkdownView)) return;
            if (!view.containerEl.isShown() || view.containerEl.offsetWidth === 0) return;

            const mode = this.getMode(view);
            const pane: Pane = { view, leaf, mode };
            if (mode === VIEW_MODE.LEGACY) {
                pane.cmEditor = (view as any).sourceMode.cmEditor;
            } else if (mode !== VIEW_MODE.PREVIEW) {
                pane.cmEditor = (view.editor as any).cm;
            }

            if (view === activeView) {
                this.activePane = pane;
                this.panes.unshift(pane);
            } else {
                this.panes.push(pane);
            }
        });
    }

    getMode(currentView: View): VIEW_MODE {
        // @ts-ignore
        const isLegacy = this.app.vault.getConfig("legacyEditor")

        if (currentView.getState().mode === 'preview') {
            return VIEW_MODE.PREVIEW;
        } else if (isLegacy) {
            return VIEW_MODE.LEGACY;
        } else if (currentView.getState().mode === 'source') {
            const isLivePreview = (<{ editor?: { cm: EditorView } }><unknown>currentView).editor.cm.state.field(editorLivePreviewField)
            if (isLivePreview) return VIEW_MODE.LIVE_PREVIEW;
            return VIEW_MODE.SOURCE;
        }
    }

    getPreviewEl(view: MarkdownView): HTMLElement {
        return (view as any).previewMode.containerEl.querySelector('div.markdown-preview-view');
    }

    handleJumpToLink = () => {
        const {settings: {letters} } = this

        this.showHints(({ view, mode, cmEditor }) => {
            switch (mode) {
                case VIEW_MODE.LEGACY:
                    return { sourceHints: new LegacySourceLinkProcessor(cmEditor as Editor, letters).init() };
                case VIEW_MODE.LIVE_PREVIEW: {
                    const previewViewEl: HTMLElement = (view as any).currentMode.editor.containerEl;
                    const [previewHints, sourceHints] = new LivePreviewLinkProcessor(previewViewEl, cmEditor as EditorView, letters).init();
                    return { previewHints, sourceHints };
                }
                case VIEW_MODE.PREVIEW: {
                    return { previewHints: new PreviewLinkProcessor(this.getPreviewEl(view), letters).init() };
                }
                case VIEW_MODE.SOURCE:
                    return { sourceHints: new CM6LinkProcessor(cmEditor as EditorView, letters).init() };
            }
        });
    }

    /*
    *  caseSensitive is only for lightspeed and shall not affect jumpToAnywhere, so it is true
    *  by default
    */
    handleJumpToRegex = (stringToSearch?: string, caseSensitive: boolean = true) => {
        const {settings: {letters, jumpToAnywhereRegex}} = this
        const whatToLookAt = stringToSearch || jumpToAnywhereRegex;

        this.showHints(({ view, mode, cmEditor }) => {
            switch (mode) {
                case VIEW_MODE.SOURCE:
                case VIEW_MODE.LIVE_PREVIEW:
                    return { sourceHints: new CM6RegexProcessor(cmEditor as EditorView, letters, whatToLookAt, caseSensitive).init() };
                case VIEW_MODE.LEGACY:
                    return { sourceHints: new LegacyRegexpProcessor(cmEditor as Editor, whatToLookAt, letters, caseSensitive).init() };
                case VIEW_MODE.PREVIEW:
                    return { textHints: getPreviewTextHints(this.getPreviewEl(view), whatToLookAt, caseSensitive) };
            }
        });
    }

    /** Collect the hints of all panes, label them as one set, draw them, and wait for the keys. */
    showHints(collect: (pane: Pane) => Partial<PaneHints>) {
        const { letters, jumpToLinkIfOneLinkOnly } = this.settings;

        const paneHints: PaneHints[] = this.panes.map(pane => {
            let hints: Partial<PaneHints> = {};
            try {
                hints = collect(pane);
            } catch (e) {
                // One pane that fails must not stop the others
                console.error('Jump to link: can not read pane', pane.view.file?.path, e);
            }
            return { pane, previewHints: hints.previewHints ?? [], sourceHints: hints.sourceHints ?? [], textHints: hints.textHints ?? [] };
        });

        const paneOfHint = new Map<LinkHintBase, Pane>();
        paneHints.forEach(({ pane, previewHints, sourceHints, textHints }) => {
            [...previewHints, ...sourceHints, ...textHints].forEach(hint => paneOfHint.set(hint, pane));
        });

        const linkHints = assignLetters(Array.from(paneOfHint.keys()), letters);
        if (!linkHints.length) {
            return;
        }

        if (linkHints.length === 1 && jumpToLinkIfOneLinkOnly) {
            this.handleHotkey(false, linkHints[0], paneOfHint.get(linkHints[0]));
            return;
        }

        paneHints.forEach(hints => this.drawHints(hints));
        this.handleActions(linkHints, paneOfHint);
    }

    drawHints({ pane: { view, mode, cmEditor }, previewHints, sourceHints, textHints }: PaneHints) {
        const preview = previewHints.filter(hint => hint.letter);
        const source = sourceHints.filter(hint => hint.letter);

        const track = (hints: LinkHintBase[], elements: HTMLElement[]) =>
            elements.forEach((el, i) => this.popovers.push({ letter: hints[i].letter, el }));

        track(preview, displayPreviewPopovers(preview));
        if (textHints.length) {
            const text = textHints.filter(hint => hint.letter);
            track(text, displayTextPopovers(this.getPreviewEl(view), text));
        }
        if (mode === VIEW_MODE.LEGACY) {
            track(source, displaySourcePopovers(cmEditor as Editor, source));
        } else if (source.length) {
            this.updateMarks(cmEditor as EditorView, marks => marks.setLinks(source));
        }
    }

    /** Change the labels inside one CM6 editor. The empty dispatch makes CodeMirror draw them. */
    updateMarks(cmEditor: EditorView, change: (marks: MarkPlugin) => void) {
        const marks: MarkPlugin | null = cmEditor.plugin(this.markViewPlugin);
        if (!marks) return;
        change(marks);
        cmEditor.dispatch();
    }

    updateAllMarks(change: (marks: MarkPlugin) => void) {
        this.panes.forEach(({ cmEditor }) => {
            if (cmEditor instanceof EditorView) {
                this.updateMarks(cmEditor, marks => { if (marks.visible) change(marks); });
            }
        });
    }

    /**
     * Listen in every window that has a pane: a popout window has its own document,
     * and the keyboard focus can be outside of the panes with labels.
     */
    listen(onKeyDown: (event: KeyboardEvent) => void, onClick: () => void) {
        this.stopListening?.();
        const docs = new Set<Document>([document, activeDocument, ...this.panes.map(({ view }) => view.containerEl.ownerDocument)]);
        docs.forEach(doc => {
            // A web page inside a pane keeps its keys: this document would not get them
            const focused = doc.activeElement;
            if (focused && ['IFRAME', 'WEBVIEW'].includes(focused.tagName)) (focused as HTMLElement).blur();
            doc.addEventListener('keydown', onKeyDown, { capture: true });
            doc.addEventListener('click', onClick, { capture: true });
        });
        this.stopListening = () => {
            docs.forEach(doc => {
                doc.removeEventListener('keydown', onKeyDown, { capture: true });
                doc.removeEventListener('click', onClick, { capture: true });
            });
            this.stopListening = undefined;
        };
    }

    // adapted from: https://github.com/mrjackphil/obsidian-jump-to-link/issues/35#issuecomment-1085905668
    handleLightspeedJump() {
        // this element doesn't exist in cm5/has a different class, so lightspeed will not work in cm5
        const containers = this.panes
            .map(({ view, mode }) => mode === VIEW_MODE.PREVIEW
                ? this.getPreviewEl(view)
                : view.contentEl.querySelector<HTMLElement>('.cm-contentContainer'))
            .filter(el => el)
            .map(el => ({ el, color: el.style.color }));

        if (containers.length === 0) return;

        // change all text color to gray
        containers.forEach(({ el }) => { el.style.color = 'var(--jump-to-link-lightspeed-color)'; });

        const stop = () => {
            this.stopListening?.();
            containers.forEach(({ el, color }) => { el.style.color = color; });
        };

        const keyArray: string[] = [];
        const grabKey = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();

            if (event.repeat) return;

            // handle Escape to reject the mode
            if (event.key === 'Escape') {
                stop();
                return;
            }

            // test if keypress is capitalized
            if (/^[\w\S\W]$/i.test(event.key)) {
                const isCapital = event.shiftKey;
                keyArray.push(isCapital ? event.key.toUpperCase() : event.key);
            }

            // stop when length of array is equal to lightspeedCharacterCount
            if (keyArray.length === this.settings.lightspeedCharacterCount) {
                const stringToSearch = this.settings.lightspeedJumpToStartOfWord
                    ? "\\b" + keyArray.join("")
                    : keyArray.join("");

                stop();
                this.handleJumpToRegex(stringToSearch, this.settings.lightspeedCaseSensitive);
                if (!this.isLinkHintActive) {
                    // No match, or one match and a jump: the user can still be typing
                    const keys = new LabelKeys([]);
                    keys.close(event.key, now() + GRACE_AFTER_JUMP);
                    this.listenForLabels(keys);
                }
            }
        };

        this.listen(grabKey, stop);
    }

    handleHotkey(heldShiftKey: boolean, link: SourceLinkHint | LinkHintBase, pane: Pane) {
        const { workspace } = this.app;
        const isSamePane = pane === this.activePane;

        if (!isSamePane) {
            // `focus` also moves the keyboard. Without it, the next key goes to the old pane.
            workspace.setActiveLeaf(pane.leaf, { focus: true });
        }

        if ((link.linkText === undefined || link.linkText === '') && link.linkElement) {
            const event = new MouseEvent("click", {
                bubbles: true,
                cancelable: true,
                view: window,
                metaKey: heldShiftKey,
            });
            link.linkElement.dispatchEvent(event);
        } else if (link.type === 'internal') {
            const file = pane.view.file;
            if (file) {
                // the second argument is for the link resolution
                workspace.openLinkText(decodeURI(link.linkText), file.path, heldShiftKey, {active: true});
            }
        } else if (link.type === 'external') {
            window.open(link.linkText);
        } else if (pane.mode === VIEW_MODE.PREVIEW) {
            this.selectText((link as TextHint).range, isSamePane && heldShiftKey);
        } else {
            const { index } = link as SourceLinkHint;
            const editor = pane.cmEditor;
            if (editor instanceof EditorView) {
                // The saved cursor is only good for the editor it comes from
                const { vimMode, anchor, editor: cursorEditor } = this.cursorBeforeJump;
                const isSavedCursor = cursorEditor !== undefined && cursorEditor === (editor as any).cm;
                const isVisualMode = isSavedCursor && (vimMode === 'visual' || vimMode === 'visual block');

                // A selection can not go from one pane to another one: there, only move the cursor
                if (isSamePane && (heldShiftKey || isVisualMode)) {
                    const from = isSavedCursor && anchor !== undefined ? anchor : editor.state.selection.main.anchor;
                    editor.dispatch({ selection: EditorSelection.range(from, index) });
                } else {
                    editor.dispatch({ selection: EditorSelection.cursor(index) });
                }
            } else {
                editor.setCursor(editor.posFromIndex(index));
            }
        }
    }

    /** Reading mode has no cursor: select the word, or extend the selection up to it */
    selectText(range: Range, extend: boolean) {
        const selection = range.startContainer.ownerDocument.getSelection();
        if (extend && selection.rangeCount) {
            selection.extend(range.endContainer, range.endOffset);
        } else {
            selection.removeAllRanges();
            selection.addRange(range);
        }
    }

    /** Remove the labels of all panes and give the keyboard back */
    cancel() {
        this.stopListening?.();
        this.clearLabels();
    }

    clearLabels() {
        this.popovers.forEach(({ el }) => el.remove());
        this.popovers = [];
        this.updateAllMarks(marks => marks.clean());
        this.isLinkHintActive = false;
    }

    /** Keep only the labels that start with what the user typed, in all panes */
    filterHints(typed: string) {
        this.popovers = this.popovers.filter(({ letter, el }) => {
            const keep = letter.startsWith(typed);
            keep ? el.classList.add('matched') : el.remove();
            return keep;
        });
        this.updateAllMarks(marks => marks.filterWithPrefix(typed));
    }

    handleActions(linkHints: LinkHintBase[], paneOfHint: Map<LinkHintBase, Pane>): void {
        this.listenForLabels(new LabelKeys(linkHints), paneOfHint);
        this.isLinkHintActive = true;
    }

    /** Listens past the end of the labels, so that a late key of a label does not get into a note: see LabelKeys */
    listenForLabels(keys: LabelKeys<LinkHintBase>, paneOfHint?: Map<LinkHintBase, Pane>) {
        const handleKeyDown = (event: KeyboardEvent): void => {
            const action = keys.press(toKeyPress(event));
            if (action.type === 'pass') return;
            if (action.type === 'done') {
                this.stopListening?.();
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();

            switch (action.type) {
                case 'filter':
                    this.filterHints(action.typed);
                    break;
                case 'jump':
                    this.clearLabels();
                    this.handleHotkey(action.shiftKey, action.hint, paneOfHint.get(action.hint));
                    keys.close(event.key, now() + GRACE_AFTER_JUMP);
                    break;
                case 'close':
                    this.clearLabels();
                    // Escape is on purpose: the user can type at once
                    keys.close(event.key, writesText(event) ? now() + GRACE_AFTER_WRONG_KEY : 0);
                    break;
            }
        };

        this.listen(handleKeyDown, () => this.cancel());
    }

    /**
     * CodeMirror's vim automatically exits visual mode when executing a command.
     * This keeps track of selection changes so we can restore the selection.
     *
     * This is the same approach taken by the obsidian-vimrc-plugin
     */
    watchForSelectionChange() {
        const updateSelection = this.updateSelection.bind(this)
        const watchForChanges = () => {
            const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
            const cm: Editor | undefined = (editor as any)?.cm?.cm;

            if (cm && !(cm as any)._handlers.cursorActivity.includes(updateSelection)) {
                cm.on("cursorActivity", updateSelection);
                this.register(() => cm.off("cursorActivity", updateSelection));
            }
        }
        this.registerEvent(this.app.workspace.on("active-leaf-change", watchForChanges));
        this.registerEvent(this.app.workspace.on("file-open", watchForChanges));
        watchForChanges();
    }

    updateSelection(editor: Editor) {
        const anchor = editor.listSelections()[0]?.anchor
        this.currentCursor = {
            anchor: anchor ? editor.indexFromPos(anchor) : undefined,
            vimMode: editor.state.vim?.mode,
            editor,
        }
    }
}

class SettingTab extends PluginSettingTab {
    plugin: JumpToLink

    constructor(app: App, plugin: JumpToLink) {
        super(app, plugin)

        this.plugin = plugin
    }

    display(): void {
        let {containerEl} = this;

        containerEl.empty();

        containerEl.createEl('h2', {text: 'Settings for Jump To Link.'});

        new Setting(containerEl)
            .setName('Characters used for link hints')
            .setDesc('The characters placed next to each link after enter link-hint mode.')
            .addText(cb => {
                cb.setValue(this.plugin.settings.letters)
                    .onChange((value: string) => {
                        this.plugin.settings.letters = value
                        this.plugin.saveData(this.plugin.settings)
                    })
            });

        new Setting(containerEl)
            .setName('Jump To Anywhere')
            .setDesc("Regex based navigating in editor mode")
            .addText((text) =>
                text
                    .setPlaceholder('Custom Regex')
                    .setValue(this.plugin.settings.jumpToAnywhereRegex)
                    .onChange(async (value) => {
                        this.plugin.settings.jumpToAnywhereRegex = value;
                        await this.plugin.saveData(this.plugin.settings);
                    })
            );

        new Setting(containerEl)
            .setName('Lightspeed regex case sensitivity')
            .setDesc(
                'If enabled, the regex for matching will be case sensitive.'
            )
            .addToggle((toggle) => {
                toggle.setValue(this.plugin.settings.lightspeedCaseSensitive)
                    .onChange(async (state) => {
                    this.plugin.settings.lightspeedCaseSensitive = state;
                    await this.plugin.saveData(this.plugin.settings);
                });
            });

        new Setting(containerEl)
            .setName('Jump to Link If Only One Link In Page')
            .setDesc(
                'If enabled, auto jump to link if there is only one link in page'
            )
            .addToggle((toggle) => {
                toggle.setValue(this.plugin.settings.jumpToLinkIfOneLinkOnly)
                    .onChange(async (state) => {
                    this.plugin.settings.jumpToLinkIfOneLinkOnly = state;
                    await this.plugin.saveData(this.plugin.settings);
                });
            });

        new Setting(containerEl)
            .setName('Lightspeed only jumps to start of words')
            .setDesc(
                'If enabled, lightspeed jumps will only target characters occuring at the start of words.'
            )
            .addToggle((toggle) => {
                toggle.setValue(this.plugin.settings.lightspeedJumpToStartOfWord)
                    .onChange(async (state) => {
                    this.plugin.settings.lightspeedJumpToStartOfWord = state;
                    await this.plugin.saveData(this.plugin.settings);
                });
            });

        new Setting(containerEl)
            .setName('Number of characters for Lightspeed jump')
            .setDesc(
                'Determines how many characters you need to type to perform a Lightspeed jump.'
            )
            .addText(
                (text) =>
                    (text
                        .setValue(String(this.plugin.settings.lightspeedCharacterCount))
                        .onChange(async (value) => {
                            const num = Number(value);
                            if (!isNaN(num)) {
                                this.plugin.settings.lightspeedCharacterCount = num;
                                await this.plugin.saveData(this.plugin.settings);
                            }
                        }).inputEl.type = "number")
            );
    }
}
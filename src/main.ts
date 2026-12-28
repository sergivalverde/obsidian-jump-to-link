import {App, MarkdownView, Plugin, PluginSettingTab, Setting, View, editorLivePreviewField} from 'obsidian';
import {Editor} from 'codemirror';
import {EditorSelection} from "@codemirror/state";
import {EditorView, ViewPlugin} from "@codemirror/view";
import {LinkHintBase, PreviewLinkHint, Settings, SourceLinkHint} from 'types';
import {MarkPlugin} from "./cm6-widget/MarkPlugin";
import {displaySourcePopovers, getLinkHintLetters} from "./utils/common";
import {displayPreviewPopovers} from "./utils/preview";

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
}

interface ViewState {
    view: View;
    leaf: any;
    mode: VIEW_MODE;
    contentEl: HTMLElement;
    cmEditor?: Editor | EditorView;
}

export default class JumpToLink extends Plugin {
    isLinkHintActive: boolean = false;
    settings: Settings;
    prefixInfo: { prefix: string, shiftKey: boolean } | undefined = undefined;
    markViewPlugin: ViewPlugin<any>
    currentCursor: CursorState = {};
    cursorBeforeJump: CursorState = {};
    activeViewId: string | undefined;
    visibleViews: Map<string, ViewState> = new Map();

    // Document-level listener references for cleanup
    private _keyDownHandler: ((e: KeyboardEvent) => void) | undefined;
    private _dismissOnClick: (() => void) | undefined;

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
        if (this.isLinkHintActive) {
            this.removePopovers();
        }
        document.querySelectorAll('.jl.popover').forEach(e => e.remove());
        console.log('unloading jump to links plugin');
    }

    action(type: 'link' | 'regexp' | 'lightspeed') {
        if (this.isLinkHintActive) {
            return;
        }

        const activeViewOfType = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!activeViewOfType) return;

        this.cursorBeforeJump = this.currentCursor;

        // Populate visibleViews with full state for all visible markdown views
        this.visibleViews.clear();
        this.activeViewId = undefined;

        this.app.workspace.iterateAllLeaves(leaf => {
            if (leaf.view instanceof MarkdownView) {
                const view = leaf.view;

                // Only include views that are actually visible on screen
                // (skip hidden tabs, collapsed panels, etc.)
                if (!view.containerEl.isShown() || view.containerEl.offsetWidth === 0) {
                    return;
                }

                const mode = this.getMode(view);
                const contentEl = view.contentEl;
                const viewId = (leaf as any).id || (view.getViewType() + '-' + view.containerEl.id);

                let cmEditor: Editor | EditorView | undefined;
                switch (mode) {
                    case VIEW_MODE.LEGACY:
                        cmEditor = (view as any).sourceMode?.cmEditor;
                        break;
                    case VIEW_MODE.LIVE_PREVIEW:
                    case VIEW_MODE.SOURCE:
                        cmEditor = (<{ editor?: { cm: EditorView } }><unknown>view).editor?.cm;
                        break;
                }

                this.visibleViews.set(viewId, { view, leaf, mode, contentEl, cmEditor });

                if (view === activeViewOfType) {
                    this.activeViewId = viewId;
                }
            }
        });

        // Clear any stale MarkPlugin state from all CM6 editors before activation
        this.visibleViews.forEach(({ mode, cmEditor }) => {
            if ((mode === VIEW_MODE.SOURCE || mode === VIEW_MODE.LIVE_PREVIEW) && cmEditor) {
                try {
                    const plugin = (cmEditor as EditorView).plugin(this.markViewPlugin);
                    plugin?.clean();
                    (cmEditor as EditorView).dispatch();
                } catch (e) {
                    // Plugin may not be available
                }
            }
        });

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

    handleJumpToLink = () => {
        const {settings: {letters} } = this

        const allLinkHints: LinkHintBase[] = [];
        const allLinkHintHtmlElements: HTMLElement[] = [];
        const viewIdMap: Map<string, View> = new Map();

        // Per-view collected hints (needed for rendering phase)
        const viewHints: Map<string, {
            previewHints?: PreviewLinkHint[],
            sourceHints?: SourceLinkHint[],
        }> = new Map();

        // === PHASE 1: Collect hints from all views (no rendering) ===
        this.visibleViews.forEach(({ view, mode, cmEditor }, viewId) => {
            viewIdMap.set(viewId, view);

            try {
                switch (mode) {
                    case VIEW_MODE.LEGACY: {
                        const editor = cmEditor as Editor;
                        const hints = new LegacySourceLinkProcessor(editor, letters).init();
                        hints.forEach(hint => { hint.viewId = viewId; });
                        allLinkHints.push(...hints);
                        viewHints.set(viewId, { sourceHints: hints });
                        break;
                    }
                    case VIEW_MODE.LIVE_PREVIEW: {
                        const cm6Editor = cmEditor as EditorView;
                        const previewViewEl: HTMLElement = (view as any).currentMode.editor.containerEl;
                        const [previewLinkHints, sourceLinkHints] = new LivePreviewLinkProcessor(previewViewEl, cm6Editor, letters).init();
                        previewLinkHints.forEach(hint => { hint.viewId = viewId; });
                        sourceLinkHints.forEach(hint => { hint.viewId = viewId; });
                        allLinkHints.push(...previewLinkHints, ...sourceLinkHints);
                        viewHints.set(viewId, { previewHints: previewLinkHints, sourceHints: sourceLinkHints });
                        break;
                    }
                    case VIEW_MODE.PREVIEW: {
                        const previewViewEl: HTMLElement = (view as any).previewMode.containerEl.querySelector('div.markdown-preview-view');
                        const hints = new PreviewLinkProcessor(previewViewEl, letters).init();
                        hints.forEach(hint => { hint.viewId = viewId; });
                        allLinkHints.push(...hints);
                        viewHints.set(viewId, { previewHints: hints });
                        break;
                    }
                    case VIEW_MODE.SOURCE: {
                        const cm6Editor = cmEditor as EditorView;
                        const hints = new CM6LinkProcessor(cm6Editor, letters).init();
                        hints.forEach(hint => { hint.viewId = viewId; });
                        allLinkHints.push(...hints);
                        viewHints.set(viewId, { sourceHints: hints });
                        break;
                    }
                }
            } catch (e) {
                console.error('Error processing view:', viewId, e);
            }
        });

        // === PHASE 2: Assign letters globally ===
        if (allLinkHints.length > 0) {
            const {letters} = this.settings;
            const newLetters = getLinkHintLetters(letters, allLinkHints.length);
            allLinkHints.forEach((hint, idx) => {
                hint.letter = newLetters[idx];
            });
        }

        // === PHASE 3: Render visual elements with correct letters ===
        this.visibleViews.forEach(({ mode, cmEditor }, viewId) => {
            const vh = viewHints.get(viewId);
            if (!vh) return;

            try {
                switch (mode) {
                    case VIEW_MODE.LEGACY: {
                        if (vh.sourceHints?.length) {
                            const elements = displaySourcePopovers(cmEditor as Editor, vh.sourceHints);
                            allLinkHintHtmlElements.push(...elements);
                        }
                        break;
                    }
                    case VIEW_MODE.LIVE_PREVIEW: {
                        const cm6Editor = cmEditor as EditorView;
                        if (vh.previewHints?.length) {
                            const elements = displayPreviewPopovers(vh.previewHints as PreviewLinkHint[]);
                            allLinkHintHtmlElements.push(...elements);
                        }
                        if (vh.sourceHints?.length) {
                            cm6Editor.plugin(this.markViewPlugin)?.setLinks(vh.sourceHints);
                        }
                        cm6Editor.dispatch();
                        break;
                    }
                    case VIEW_MODE.PREVIEW: {
                        if (vh.previewHints?.length) {
                            const elements = displayPreviewPopovers(vh.previewHints as PreviewLinkHint[]);
                            allLinkHintHtmlElements.push(...elements);
                        }
                        break;
                    }
                    case VIEW_MODE.SOURCE: {
                        const cm6Editor = cmEditor as EditorView;
                        if (vh.sourceHints?.length) {
                            cm6Editor.plugin(this.markViewPlugin)?.setLinks(vh.sourceHints);
                        }
                        cm6Editor.dispatch();
                        break;
                    }
                }
            } catch (e) {
                console.error('Error rendering view:', viewId, e);
            }
        });

        this.handleActions(allLinkHints, allLinkHintHtmlElements, viewIdMap);
    }

    /*
    *  caseSensitive is only for lightspeed and shall not affect jumpToAnywhere, so it is true
    *  by default
    */
    handleJumpToRegex = (stringToSearch?: string, caseSensitive: boolean = true) => {
        const {settings: {letters, jumpToAnywhereRegex}} = this
        const whatToLookAt = stringToSearch || jumpToAnywhereRegex;

        const allRegexHints: LinkHintBase[] = [];
        const allLinkHintHtmlElements: HTMLElement[] = [];
        const viewIdMap: Map<string, View> = new Map();

        // Per-view collected hints (needed for rendering phase)
        const viewHints: Map<string, SourceLinkHint[]> = new Map();

        // === PHASE 1: Collect hints (no rendering) ===
        this.visibleViews.forEach(({ view, mode, cmEditor }, viewId) => {
            viewIdMap.set(viewId, view);

            try {
                switch (mode) {
                    case VIEW_MODE.SOURCE:
                    case VIEW_MODE.LIVE_PREVIEW: {
                        const cm6Editor = cmEditor as EditorView;
                        const regexHints = new CM6RegexProcessor(cm6Editor, letters, whatToLookAt, caseSensitive).init();
                        regexHints.forEach(hint => { hint.viewId = viewId; });
                        allRegexHints.push(...regexHints);
                        viewHints.set(viewId, regexHints);
                        break;
                    }
                    case VIEW_MODE.LEGACY: {
                        const editor = cmEditor as Editor;
                        const hints = new LegacyRegexpProcessor(editor, whatToLookAt, letters, caseSensitive).init();
                        hints.forEach(hint => { hint.viewId = viewId; });
                        allRegexHints.push(...hints);
                        viewHints.set(viewId, hints);
                        break;
                    }
                    case VIEW_MODE.PREVIEW:
                        // Preview mode doesn't support regex jumping
                        break;
                }
            } catch (e) {
                console.error('Error processing regex for view:', viewId, e);
            }
        });

        // === PHASE 2: Assign letters globally ===
        if (allRegexHints.length > 0) {
            const newLetters = getLinkHintLetters(letters, allRegexHints.length);
            allRegexHints.forEach((hint, idx) => {
                hint.letter = newLetters[idx];
            });
        }

        // === PHASE 3: Render visual elements with correct letters ===
        this.visibleViews.forEach(({ mode, cmEditor }, viewId) => {
            const hints = viewHints.get(viewId);
            if (!hints?.length) return;

            try {
                switch (mode) {
                    case VIEW_MODE.SOURCE:
                    case VIEW_MODE.LIVE_PREVIEW: {
                        const cm6Editor = cmEditor as EditorView;
                        cm6Editor.plugin(this.markViewPlugin)?.setLinks(hints);
                        cm6Editor.dispatch();
                        break;
                    }
                    case VIEW_MODE.LEGACY: {
                        const elements = displaySourcePopovers(cmEditor as Editor, hints);
                        allLinkHintHtmlElements.push(...elements);
                        break;
                    }
                }
            } catch (e) {
                console.error('Error rendering regex view:', viewId, e);
            }
        });

        this.handleActions(allRegexHints, allLinkHintHtmlElements, viewIdMap);
    }

    // adapted from: https://github.com/mrjackphil/obsidian-jump-to-link/issues/35#issuecomment-1085905668
    handleLightspeedJump() {
        // Collect all CM6 content containers to gray out across all visible views
        const originalColors: Array<{ el: HTMLElement, color: string }> = [];

        this.visibleViews.forEach(({ contentEl, mode }) => {
            if (mode === VIEW_MODE.SOURCE || mode === VIEW_MODE.LIVE_PREVIEW) {
                const contentContainerColor = contentEl.getElementsByClassName("cm-contentContainer");
                if (contentContainerColor.length > 0) {
                    const el = contentContainerColor[0] as HTMLElement;
                    originalColors.push({ el, color: el.style.color });
                    el.style.color = 'var(--jump-to-link-lightspeed-color)';
                }
            }
        });

        if (originalColors.length === 0) return;

        const restoreColors = () => {
            originalColors.forEach(({ el, color }) => {
                el.style.color = color;
            });
        };

        const keyArray: string[] = [];
        const grabKey = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();

            // handle Escape to reject the mode
            if (event.key === 'Escape') {
                document.removeEventListener("keydown", grabKey, { capture: true });
                restoreColors();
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

                this.handleJumpToRegex(stringToSearch, this.settings.lightspeedCaseSensitive);

                document.removeEventListener("keydown", grabKey, { capture: true });
                restoreColors();
            }
        };

        document.addEventListener('keydown', grabKey, { capture: true });
    }

    handleHotkey(heldShiftKey: boolean, link: SourceLinkHint | LinkHintBase, viewIdMap?: Map<string, View>) {
        // Determine the target view and switch focus
        let targetViewState: ViewState | undefined;

        if (link.viewId && this.visibleViews.has(link.viewId)) {
            targetViewState = this.visibleViews.get(link.viewId);
            if (targetViewState?.leaf) {
                this.app.workspace.setActiveLeaf(targetViewState.leaf);
            }
        } else if (this.activeViewId) {
            targetViewState = this.visibleViews.get(this.activeViewId);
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
            // Use the target view's file for link resolution
            const file = targetViewState
                ? (targetViewState.view as any)?.file
                : this.app.workspace.getActiveFile();
            if (file) {
                // the second argument is for the link resolution
                this.app.workspace.openLinkText(decodeURI(link.linkText), file.path, heldShiftKey, {active: true});
            }
        } else if (link.type === 'external') {
            window.open(link.linkText);
        } else {
            // Use the target view's editor, not a single stored editor
            const editor = targetViewState?.cmEditor;
            if (!editor) return;

            if (editor instanceof EditorView) {
                const index = (link as SourceLinkHint).index;
                const {vimMode, anchor} = this.cursorBeforeJump;
                const useSelection = heldShiftKey || (vimMode === 'visual' || vimMode === 'visual block')

                if (useSelection && anchor !== undefined) {
                    editor.dispatch({selection: EditorSelection.range(anchor, index)})
                } else {
                    editor.dispatch({ selection: EditorSelection.cursor(index) })
                }
            } else {
                (editor as Editor).setCursor((editor as Editor).posFromIndex((<SourceLinkHint>link).index));
            }
        }
    }

    removePopovers(linkHintHtmlElements: HTMLElement[] | undefined = []) {
        // 1. Remove tracked HTML elements (preview/live-preview/legacy popovers)
        linkHintHtmlElements?.forEach(e => e.remove());

        // 2. Clean CM6 MarkPlugin decorations in ALL CM6 editors and dispatch to update visuals
        this.visibleViews.forEach(({ mode, cmEditor }) => {
            if ((mode === VIEW_MODE.SOURCE || mode === VIEW_MODE.LIVE_PREVIEW) && cmEditor) {
                try {
                    const editorView = cmEditor as EditorView;
                    editorView.plugin(this.markViewPlugin)?.clean();
                    editorView.dispatch();
                } catch (e) {
                    // Plugin may not be available if view was closed during hint mode
                }
            }
        });

        // 3. Fallback sweep: remove any orphaned .jl.popover in the entire document
        document.querySelectorAll('.jl.popover').forEach(e => e.remove());

        // 4. Clean up document-level listeners
        if (this._keyDownHandler) {
            document.removeEventListener('keydown', this._keyDownHandler, { capture: true });
            this._keyDownHandler = undefined;
        }
        if (this._dismissOnClick) {
            document.removeEventListener('click', this._dismissOnClick, { capture: true });
            this._dismissOnClick = undefined;
        }

        this.prefixInfo = undefined;
        this.app.workspace.updateOptions();
        this.isLinkHintActive = false;
    }

    removePopoversWithoutPrefixEventKey(eventKey: string, linkHintHtmlElements: HTMLElement[] | undefined = []) {
        // 1. Filter tracked HTML elements (preview/live-preview/legacy)
        linkHintHtmlElements?.forEach(e => {
            const text = e.textContent || '';
            if (text.length == 2 && text[0] == eventKey) {
                e.classList.add("matched");
                return;
            }
            e.remove();
        });

        // 2. Sweep document for any .jl.popover elements (covers all views + legacy widgets)
        document.querySelectorAll('.jl.popover').forEach(e => {
            const text = e.textContent || '';
            if (text.length == 2 && text[0] == eventKey) {
                e.classList.add("matched");
                return;
            }
            e.remove();
        });

        // 3. Filter CM6 MarkPlugin in ALL CM6 editors and dispatch to update visuals
        this.visibleViews.forEach(({ mode, cmEditor }) => {
            if ((mode === VIEW_MODE.SOURCE || mode === VIEW_MODE.LIVE_PREVIEW) && cmEditor) {
                try {
                    const editorView = cmEditor as EditorView;
                    editorView.plugin(this.markViewPlugin)?.filterWithEventKey(eventKey);
                    editorView.dispatch();
                } catch (e) {
                    // Plugin may not be available
                }
            }
        });

        this.app.workspace.updateOptions();
    }

    handleActions(linkHints: LinkHintBase[], linkHintHtmlElements?: HTMLElement[], viewIdMap?: Map<string, View>): void {
        if (!linkHints.length) {
            return;
        }

        const linkHintMap: { [letter: string]: LinkHintBase } = {};
        linkHints.forEach(x => linkHintMap[x.letter] = x);

        const handleKeyDown = (event: KeyboardEvent): void => {
            if (['Shift', 'Control', 'CapsLock', 'ScrollLock', 'GroupNext', 'Meta'].includes(event.key)) {
                return;
            }

            const eventKey = event.key.toUpperCase();
            const prefixes = new Set(Object.keys(linkHintMap).filter(x => x.length > 1).map(x => x[0]));

            let linkHint: LinkHintBase;
            if (this.prefixInfo) {
                linkHint = linkHintMap[this.prefixInfo.prefix + eventKey];
            } else {
                linkHint = linkHintMap[eventKey];
                if (!linkHint && prefixes && prefixes.has(eventKey)) {
                    this.prefixInfo = {prefix: eventKey, shiftKey: event.shiftKey};

                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();

                    this.removePopoversWithoutPrefixEventKey(eventKey, linkHintHtmlElements);

                    return;
                }
            }

            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();

            const heldShiftKey = this.prefixInfo?.shiftKey || event.shiftKey;

            // Navigate first, then clean up — updateOptions() in removePopovers
            // can trigger layout changes that interfere with setActiveLeaf/openLinkText
            linkHint && this.handleHotkey(heldShiftKey, linkHint, viewIdMap);

            this.removePopovers(linkHintHtmlElements);
        };

        if (linkHints.length === 1 && this.settings.jumpToLinkIfOneLinkOnly) {
            const heldShiftKey = this.prefixInfo?.shiftKey;
            this.handleHotkey(heldShiftKey, linkHints[0], viewIdMap);
            this.removePopovers(linkHintHtmlElements);
            return;
        }

        // Store references for cleanup and use document-level listeners
        this._keyDownHandler = handleKeyDown;
        document.addEventListener('keydown', handleKeyDown, { capture: true });

        this._dismissOnClick = () => {
            this.removePopovers(linkHintHtmlElements);
        };
        document.addEventListener('click', this._dismissOnClick, { capture: true, once: true });

        this.isLinkHintActive = true;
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
            vimMode: editor.state.vim?.mode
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
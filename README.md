## Obsidian Plugin: Jump to link
Quickly navigate between links, or jump to any word on the page using hotkeys.

### Jump To Link
![](https://user-images.githubusercontent.com/5632228/99727862-27fbee80-2a7e-11eb-8af2-7303cc177fca.png)

### Jump to Anywhere (RegEx based navigation)
![](https://raw.githubusercontent.com/mrjackphil/obsidian-jump-to-link/master/screenshots/jumptoanywhere.png)

### Lightspeed
![](https://raw.githubusercontent.com/mrjackphil/obsidian-jump-to-link/master/screenshots/lightspeed.gif)

### All panes at once

![Labels in two panes](./screenshots/multi-pane.png)

The three commands put labels on every note that shows on screen: splits, an open sidebar, and popout windows. Type a label, and the cursor and the keyboard go to that point in that pane.

- The active pane gets the shortest labels.
- Hidden tabs, collapsed sidebars and text that is not on screen get no labels.
- `Escape`, a key that is not a label, or a click removes the labels in all panes.
- Keys for a label do not get into your notes. After a jump, the keys that write text do nothing for 0.25 seconds. After a wrong key, it is 0.7 seconds. After `Escape` you can type at once.
- A selection (`Shift`, or vim visual mode) stays in one pane. If the target is in another pane, only the cursor moves.
- A note in reading mode has no cursor. There, `Jump to Anywhere` and `Lightspeed` select the word, and the keyboard goes to that pane.
- Do not enable this plugin and the original `Jump to link` with the same hotkeys: only one of them gets the key.

### Settings
![](./screenshots/settings.png)

### How to use (Link Navigation)
- Open command palette (`Ctrl+P`), find and choose `Jump to link` command
- You can use hotkey (`Ctrl + '` by default)
- If there are any links in opened file you should see letters over them which should be pressed to open the link
- Hold `Shift` while pressing link letters should open note in a new pane

### How to use Jump to Anywhere (Editor Navigation)
- Use the command palette, or press the hotkey (`Ctrl + ;` by default) to instantly jump to any word on the page!
- If you hold `Shift` while pressing the hotkey, you will select to the word you jump to.
- Jump to Anywhere is a RegEx based navigation feature, similar to [`vim-easymotion`](https://github.com/easymotion/vim-easymotion).
- Jump to Anywhere works both in regular editor mode, and in VIM mode!
- Custom RegEx can be configured to user preference
- Default configuration adds a label on words 3 characters or greater: [Regex: `\b\w{3,}\b`]
- Suggested `Characters used for link hints` setting for Jump to Anywhere: `asdfghjklqwertyuiopzxcvbnm`
  - These settings ensure that all 26 letters are available for jumping in documents with large amounts of text.
  - If there are more matches than available letters, the labels get two letters, then three.

### How to use Lightspeed

Lightspeed is originally a [vim plugin](https://github.com/ggandor/lightspeed.nvim) similar to vim-sneak or easymotion. See this [issue](https://github.com/mrjackphil/obsidian-jump-to-link/issues/35) for videos.

You can either assign a hotkey, or use it in combination with the [Obsidian vimrc plugin](https://github.com/esm7/obsidian-vimrc-support):

```vimrc
exmap jumpToLink obcommand jump-to-link-multi-tab:activate-lightspeed-jump
nmap gs :jumpToLink<CR>
```

The idea and original code is [from @kohane27](https://github.com/mrjackphil/obsidian-jump-to-link/issues/35#issuecomment-1085905668).

The look of it when invoked can be modified with CSS. By default, it is:

```css
.theme-dark, .theme-light {
  --jump-to-link-lightspeed-color: var(--text-muted);
}
```

Lightspeed is only supported in the new Codemirror 6 editor.

### How to install the plugin

Install plugin from the Community Plugins section.

### Development

- `npm install`, then `npm run build` makes `main.js`
- `npm test` runs the tests of the label logic (Node.js 22.18 or later)

### Known issues

- When a word starts a wrapped line, its label can show at the end of the line above.
- Canvas cards are not panes, and get no labels.

## Support

- [Patreon](https://patreon.com/mrjackphil)
- [Paypal](https://www.paypal.com/paypalme/mrjackphil)

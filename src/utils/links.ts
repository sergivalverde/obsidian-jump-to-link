/**
 * Pure link search: no DOM, no Obsidian. Tested in test/links.test.mjs.
 */

export type IndexedLink = { index: number, type: 'internal' | 'external', linkText: string }

/** Find the links in markdown source, in the order of the text */
export function findMDLinks(content: string, offset: number): IndexedLink[] {
    // expecting either [[Link]] or [[Link|Title]]
    const regExInternal = /\[\[(.+?)(\|.+?)?]]/g;
    // The target of a link stops at its own `)`: it can hold a pair of parentheses, but never go into the next link
    // expecting [Title](../example.md)
    const regExMdInternal = /\[[^\[\]]+?\]\(((?:\.\.|\w)(?:[^()\n]|\([^()\n]*\))+)\)/g;
    // expecting [Title](file://link), [Title](https://link) or any other [Jira-123](jira://bla-bla) link
    const regExExternal = /\[[^\[\]]+?\]\(([^()\n]+?:\/\/(?:[^()\n]|\([^()\n]*\))+)\)/g;
    // expecting http://hogehoge or https://hogehoge
    const regExUrl = /( |\n|^)(https?:\/\/[^ \n]+)/g;

    let indexes = new Set<number>()
    let linksWithIndex: IndexedLink[] = [];
    let regExResult;

    const addLinkToArray = (link: IndexedLink) => {
        if(indexes.has(link.index)) return
        indexes.add(link.index)
        linksWithIndex.push(link)
    }

    while(regExResult = regExInternal.exec(content)) {
        const linkText = regExResult[1]?.trim();
        addLinkToArray({ index: regExResult.index + offset, type: 'internal', linkText });
    }

    // External Link above internal, to prefer type external over interal in case of a dupe
    while(regExResult = regExExternal.exec(content)) {
        const linkText = regExResult[1];
        addLinkToArray({ index: regExResult.index + offset, type: 'external', linkText })
    }

    while(regExResult = regExMdInternal.exec(content)) {
        const linkText = regExResult[1];
        addLinkToArray({ index: regExResult.index + offset, type: 'internal', linkText });
    }

    while(regExResult = regExUrl.exec(content)) {
        const linkText = regExResult[2];
        addLinkToArray({ index: regExResult.index + offset + 1, type: 'external', linkText })
    }

    return linksWithIndex.sort((x, y) => x.index - y.index);
}

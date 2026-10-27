/**
 * SOTA Markdown & Code Block Renderer (ES Module)
 * Provides full GitHub Flavored Markdown (GFM) parsing:
 * - Code blocks with header bar, language badge, syntax highlighting, and copy button
 * - Zero-dependency Syntax Highlighter (JS/TS, Python, HTML/CSS, JSON, SQL, Bash)
 * - KaTeX-style Math formatting (inline $...$ and display $$...$$)
 * - GFM tables (responsive with clean borders)
 * - Blockquotes, headers, lists, task checkboxes, links, badges
 * - Safe HTML sanitization via DOMPurify
 */

/**
 * Escapes HTML entities to prevent injection before markdown transformation.
 */
export function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Lightweight, zero-dependency syntax highlighter for code blocks.
 * @param {string} code - Raw code string
 * @param {string} [lang=''] - Language identifier
 * @returns {string} - Tokenized HTML
 */
export function highlightCode(code, lang = '') {
    if (!code) return '';
    let escaped = escapeHtml(code);

    // Comments: // ... or /* ... */ or # ... or -- ...
    const comments = [];
    escaped = escaped.replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<!\w)#[^\n]*|--[^\n]*)/g, (m) => {
        const ph = `__COMMENT_${comments.length}__`;
        comments.push(`<span class="token-comment">${m}</span>`);
        return ph;
    });

    // Strings: "...", '...', `...`
    const strings = [];
    escaped = escaped.replace(/(&quot;[\s\S]*?&quot;|&#039;[\s\S]*?&#039;|`[\s\S]*?`)/g, (m) => {
        const ph = `__STRING_${strings.length}__`;
        strings.push(`<span class="token-string">${m}</span>`);
        return ph;
    });

    // Numbers: integer, float, hex
    escaped = escaped.replace(/\b(\d+(?:\.\d+)?(?:e[+-]?\d+)?|0x[0-9a-fA-F]+)\b/g, '<span class="token-number">$1</span>');

    // Keywords
    const keywordsRegex = /\b(abstract|as|async|await|boolean|break|byte|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|final|finally|for|from|function|get|goto|if|implements|import|in|instanceof|interface|let|new|null|of|package|private|protected|public|return|set|static|super|switch|symbol|this|throw|true|try|typeof|undefined|var|void|while|with|yield|def|elif|lambda|pass|raise|None|True|False|self|select|from|where|insert|into|update|delete|group|by|order|limit|join|left|right|inner|outer|union|table|drop|create|alter|echo|exit|fn|pub|mut|struct|impl|trait|match)\b/g;
    escaped = escaped.replace(keywordsRegex, '<span class="token-keyword">$1</span>');

    // Booleans & Special Values
    escaped = escaped.replace(/\b(true|false|null|undefined|None|True|False)\b/g, '<span class="token-boolean">$1</span>');

    // Function calls: word followed by (
    escaped = escaped.replace(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)(?=\s*\()/g, '<span class="token-function">$1</span>');

    // Restore strings
    escaped = escaped.replace(/__STRING_(\d+)__/g, (_, idx) => strings[Number(idx)]);

    // Restore comments
    escaped = escaped.replace(/__COMMENT_(\d+)__/g, (_, idx) => comments[Number(idx)]);

    return escaped;
}

/**
 * Convert full Markdown text into rich, sanitized HTML.
 * @param {string} md - Raw markdown text
 * @returns {string} - Clean, rendered HTML
 */
export function renderMarkdown(md) {
    if (!md) return '';

    let text = md;

    // 1. Extract and preserve code blocks (```lang ... ```)
    const codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_\-\+\#]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
        const placeholder = `__CODE_BLOCK_${codeBlocks.length}__`;
        codeBlocks.push({
            lang: lang.trim().toLowerCase() || 'text',
            code: code.replace(/\n$/, '')
        });
        return placeholder;
    });

    // 2. Extract and preserve block math ($$...$$)
    const blockMaths = [];
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (match, math) => {
        const placeholder = `__BLOCK_MATH_${blockMaths.length}__`;
        blockMaths.push(escapeHtml(math.trim()));
        return placeholder;
    });

    // 3. Extract and preserve inline code (`code`)
    const inlineCodes = [];
    text = text.replace(/`([^`\n]+)`/g, (match, code) => {
        const placeholder = `__INLINE_CODE_${inlineCodes.length}__`;
        inlineCodes.push(escapeHtml(code));
        return placeholder;
    });

    // 4. Escape general HTML in the remaining text
    text = escapeHtml(text);

    // 5. Inline Math: $formula$ (excluding price amounts like $10 or $29.99)
    text = text.replace(/(?<!\$)\$(?!\$)(.+?)(?<!\$)\$(?!\$)/g, (m, math) => {
        if (/^\d+(?:\.\d{2})?$/.test(math.trim())) return m;
        return `<span class="katex-inline-math">${math.trim()}</span>`;
    });

    // 6. Headers (# H1, ## H2, etc.)
    text = text.replace(/^###### (.*$)/gim, '<h6 class="md-h6">$1</h6>');
    text = text.replace(/^##### (.*$)/gim, '<h5 class="md-h5">$1</h5>');
    text = text.replace(/^#### (.*$)/gim, '<h4 class="md-h4">$1</h4>');
    text = text.replace(/^### (.*$)/gim, '<h3 class="md-h3">$1</h3>');
    text = text.replace(/^## (.*$)/gim, '<h2 class="md-h2">$1</h2>');
    text = text.replace(/^# (.*$)/gim, '<h1 class="md-h1">$1</h1>');

    // 7. Horizontal rules
    text = text.replace(/^(?:---|\*\*\*|___)\s*$/gim, '<hr class="md-hr">');

    // 8. Blockquotes (> text)
    text = text.replace(/^\&gt;\s?(.*$)/gim, '<blockquote class="md-quote">$1</blockquote>');
    // Consolidate consecutive blockquotes
    text = text.replace(/<\/blockquote>\n<blockquote class="md-quote">/g, '<br>');

    // 9. GFM Tables
    const tableRegex = /((?:^\|.+?\|\r?\n)+)/gm;
    text = text.replace(tableRegex, (tableText) => {
        const rows = tableText.trim().split('\n').map(r => r.trim());
        if (rows.length < 2) return tableText;

        let tableHtml = '<div class="md-table-wrapper"><table class="md-table">';
        let hasHeader = false;

        rows.forEach((row, idx) => {
            if (/^\|(?:\s*:?-+:?\s*\|)+$/.test(row)) {
                hasHeader = true;
                return;
            }

            const cells = row.split('|').slice(1, -1).map(c => c.trim());
            const tag = (idx === 0 || !hasHeader) ? 'th' : 'td';

            if (idx === 0) tableHtml += '<thead><tr>';
            else if (idx === 2 && hasHeader) tableHtml += '<tbody><tr>';
            else tableHtml += '<tr>';

            cells.forEach(cell => {
                tableHtml += `<${tag}>${cell}</${tag}>`;
            });

            tableHtml += '</tr>';
            if (idx === 0) tableHtml += '</thead>';
        });

        if (hasHeader) tableHtml += '</tbody>';
        tableHtml += '</table></div>';
        return tableHtml;
    });

    // 10. Lists (Unordered & Ordered)
    text = text.replace(/^\s*-\s+\[ \]\s+(.*$)/gim, '<li class="md-task-item"><input type="checkbox" disabled> $1</li>');
    text = text.replace(/^\s*-\s+\[x\]\s+(.*$)/gim, '<li class="md-task-item"><input type="checkbox" checked disabled> $1</li>');

    text = text.replace(/^\s*[\-\*]\s+(.*$)/gim, '<li class="md-li">$1</li>');
    text = text.replace(/((?:<li class="md-li(?:-task)?"[\s\S]*?<\/li>\n?)+)/g, '<ul class="md-ul">$1</ul>');

    text = text.replace(/^\s*(\d+)\.\s+(.*$)/gim, '<li class="md-oli" data-num="$1">$2</li>');
    text = text.replace(/((?:<li class="md-oli"[\s\S]*?<\/li>\n?)+)/g, '<ol class="md-ol">$1</ol>');

    // 11. Text formatting: Bold, Italic, Strikethrough
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*(.*?)\*/g, '<em>$1</em>');
    text = text.replace(/~~(.*?)~~/g, '<del>$1</del>');

    // 12. Links [title](url)
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1 <svg class="external-link-icon" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></a>');

    // 13. Newlines to <br>
    text = text.replace(/\n(?!(?:<\/(?:h[1-6]|ul|ol|li|table|blockquote|div|hr)>))/g, '<br>');

    // 14. Reinsert inline code
    text = text.replace(/__INLINE_CODE_(\d+)__/g, (m, idx) => {
        return `<code class="md-inline-code">${inlineCodes[Number(idx)]}</code>`;
    });

    // 15. Reinsert block math
    text = text.replace(/__BLOCK_MATH_(\d+)__/g, (m, idx) => {
        return `<div class="katex-block-math"><span class="math-tex">${blockMaths[Number(idx)]}</span></div>`;
    });

    // 16. Reinsert code blocks with syntax highlighting & header
    text = text.replace(/__CODE_BLOCK_(\d+)__/g, (m, idx) => {
        const item = codeBlocks[Number(idx)];
        const highlighted = highlightCode(item.code, item.lang);
        const langDisplay = item.lang ? item.lang.toUpperCase() : 'CODE';

        return `
<div class="code-block-wrapper">
    <div class="code-block-header">
        <span class="code-block-lang">${langDisplay}</span>
        <button class="code-copy-btn" data-code="${encodeURIComponent(item.code)}" title="Copy code" aria-label="Copy code">
            <svg class="copy-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span class="copy-text">Copy</span>
        </button>
    </div>
    <pre class="code-block-pre"><code class="language-${item.lang}">${highlighted}</code></pre>
</div>`;
    });

    // 17. Sanitize with DOMPurify if present
    if (typeof DOMPurify !== 'undefined') {
        return DOMPurify.sanitize(text, {
            ADD_TAGS: ['input', 'span', 'div', 'button'],
            ADD_ATTR: ['target', 'rel', 'data-code', 'data-num', 'checked', 'disabled', 'class', 'role', 'aria-label']
        });
    }

    return text;
}

/**
 * Attaches event listener delegation for "Copy Code" buttons.
 * @param {HTMLElement} container
 */
export function setupCodeCopyDelegation(container) {
    if (!container) return;

    container.addEventListener('click', async (e) => {
        const btn = e.target.closest('.code-copy-btn');
        if (!btn) return;

        const rawEncoded = btn.getAttribute('data-code');
        if (!rawEncoded) return;

        const codeToCopy = decodeURIComponent(rawEncoded);
        try {
            await navigator.clipboard.writeText(codeToCopy);
            
            const copyText = btn.querySelector('.copy-text');
            const originalText = copyText ? copyText.textContent : 'Copy';
            btn.classList.add('copied');
            if (copyText) copyText.textContent = 'Copied!';

            setTimeout(() => {
                btn.classList.remove('copied');
                if (copyText) copyText.textContent = originalText;
            }, 1800);

        } catch (err) {
            console.error('Failed to copy code:', err);
        }
    });
}

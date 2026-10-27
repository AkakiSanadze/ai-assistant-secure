/**
 * Slash Commands Menu Controller (ES Module)
 * Floating autocompletion dropdown for quick actions and prompts.
 * Triggered whenever the user types '/' into the chat textarea.
 */

export class SlashMenu {
    constructor(chatController) {
        this.chatController = chatController;
        this.inputEl = chatController.elements.userInput;
        this.isOpen = false;
        this.selectedIndex = 0;
        this.filteredCommands = [];
        this.menuEl = null;

        this.commands = [
            {
                cmd: '/agent',
                name: 'Autonomous Agent',
                desc: 'Multi-step goal solving with browser tools',
                icon: '🤖',
                badge: 'Agent',
                action: (arg) => {
                    if (this.chatController.setMode) {
                        this.chatController.setMode('agent');
                    }
                    if (arg) {
                        this.inputEl.value = arg;
                        this.chatController.handleSendMessage();
                    } else {
                        this.inputEl.value = '';
                        this.inputEl.placeholder = 'Agent Mode: What goal should I achieve?';
                        this.inputEl.focus();
                    }
                }
            },
            {
                cmd: '/search',
                name: 'Live Web Search',
                desc: 'Ground answer in live internet search results',
                icon: '🌐',
                badge: 'Search',
                action: (arg) => {
                    if (this.chatController.elements.webSearchToggle) {
                        this.chatController.elements.webSearchToggle.checked = true;
                    }
                    if (arg) {
                        this.inputEl.value = arg;
                        this.chatController.handleSendMessage();
                    } else {
                        this.inputEl.value = '';
                        this.inputEl.placeholder = 'Search web: enter your query...';
                        this.inputEl.focus();
                    }
                }
            },
            {
                cmd: '/summarize',
                name: 'Summarize Page / Text',
                desc: 'Extract key takeaways, summary & highlights',
                icon: '📄',
                badge: 'Prompt',
                action: async (arg) => {
                    if (this.chatController.triggerActiveTabAnalysis && !arg) {
                        await this.chatController.triggerActiveTabAnalysis();
                    } else {
                        this.inputEl.value = 'Please summarize the key takeaways:\n\n' + (arg || '');
                        this.inputEl.focus();
                        this.chatController.autoResizeTextarea(this.inputEl);
                    }
                }
            },
            {
                cmd: '/explain',
                name: 'Explain Simply',
                desc: 'Explain concepts with intuitive analogies',
                icon: '💡',
                badge: 'Prompt',
                action: (arg) => {
                    this.inputEl.value = 'Please explain this concept simply, step-by-step with intuitive analogies:\n\n' + (arg || '');
                    this.inputEl.focus();
                    this.chatController.autoResizeTextarea(this.inputEl);
                }
            },
            {
                cmd: '/fix',
                name: 'Fix & Refine',
                desc: 'Fix grammar, spelling, phrasing and tone',
                icon: '✍️',
                badge: 'Tool',
                action: (arg) => {
                    this.inputEl.value = 'Please proofread, correct grammar, and enhance the phrasing of the following text:\n\n' + (arg || '');
                    this.inputEl.focus();
                    this.chatController.autoResizeTextarea(this.inputEl);
                }
            },
            {
                cmd: '/translate',
                name: 'Translate',
                desc: 'Translate accurately between Georgian and English',
                icon: '🌍',
                badge: 'Tool',
                action: (arg) => {
                    this.inputEl.value = 'Please translate the following text accurately:\n\n' + (arg || '');
                    this.inputEl.focus();
                    this.chatController.autoResizeTextarea(this.inputEl);
                }
            },
            {
                cmd: '/code',
                name: 'Generate Code',
                desc: 'Write clean, robust code with comments',
                icon: '💻',
                badge: 'Code',
                action: (arg) => {
                    this.inputEl.value = 'Please write clean, production-ready code with concise comments for:\n\n' + (arg || '');
                    this.inputEl.focus();
                    this.chatController.autoResizeTextarea(this.inputEl);
                }
            },
            {
                cmd: '/clear',
                name: 'Clear Chat',
                desc: 'Reset conversation and clear chat history',
                icon: '🗑️',
                badge: 'Chat',
                action: () => {
                    if (this.chatController.clearChat) {
                        this.chatController.clearChat();
                    }
                    this.inputEl.value = '';
                }
            },
            {
                cmd: '/export',
                name: 'Export to Markdown',
                desc: 'Download current conversation as a .md file',
                icon: '📥',
                badge: 'Export',
                action: () => {
                    if (this.chatController.exportChatAsMarkdown) {
                        this.chatController.exportChatAsMarkdown();
                    }
                    this.inputEl.value = '';
                }
            }
        ];

        this.init();
    }

    init() {
        if (!this.inputEl) return;
        this.createDOM();
        this.bindEvents();
    }

    createDOM() {
        if (document.getElementById('slash-menu-popup')) return;

        const menu = document.createElement('div');
        menu.id = 'slash-menu-popup';
        menu.className = 'slash-menu-popup';
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-label', 'Slash Commands');

        // Insert before input-area-main or in body
        const inputArea = document.getElementById('input-area') || document.body;
        inputArea.appendChild(menu);
        this.menuEl = menu;
    }

    bindEvents() {
        if (!this.inputEl) return;

        this.inputEl.addEventListener('input', () => this.handleInput());
        this.inputEl.addEventListener('keydown', (e) => this.handleKeyDown(e));

        document.addEventListener('click', (e) => {
            if (this.isOpen && this.menuEl && !this.menuEl.contains(e.target) && e.target !== this.inputEl) {
                this.close();
            }
        });
    }

    handleInput() {
        const val = this.inputEl.value;
        // Check if value starts with '/' or current word starts with '/'
        const cursorPos = this.inputEl.selectionStart || val.length;
        const textBeforeCursor = val.slice(0, cursorPos);
        const lastSlashIndex = textBeforeCursor.lastIndexOf('/');

        if (lastSlashIndex !== -1 && (lastSlashIndex === 0 || /\s/.test(textBeforeCursor[lastSlashIndex - 1]))) {
            const query = textBeforeCursor.slice(lastSlashIndex).toLowerCase();
            // Filter commands
            this.filteredCommands = this.commands.filter(c => {
                return c.cmd.toLowerCase().startsWith(query) || c.name.toLowerCase().includes(query.replace('/', ''));
            });

            if (this.filteredCommands.length > 0) {
                this.selectedIndex = 0;
                this.render();
                this.open();
                return;
            }
        }

        if (this.isOpen) {
            this.close();
        }
    }

    handleKeyDown(e) {
        if (!this.isOpen) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            this.selectedIndex = (this.selectedIndex + 1) % this.filteredCommands.length;
            this.render();
            this.scrollToSelected();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this.selectedIndex = (this.selectedIndex - 1 + this.filteredCommands.length) % this.filteredCommands.length;
            this.render();
            this.scrollToSelected();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
            if (this.filteredCommands[this.selectedIndex]) {
                e.preventDefault();
                this.executeCommand(this.filteredCommands[this.selectedIndex]);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this.close();
        }
    }

    render() {
        if (!this.menuEl) return;

        this.menuEl.innerHTML = `
            <div class="slash-menu-header">
                <span>Commands</span>
                <span class="slash-hint">↑↓ navigate • ↵ select • Esc close</span>
            </div>
            <div class="slash-menu-items">
                ${this.filteredCommands.map((c, idx) => `
                    <div class="slash-item ${idx === this.selectedIndex ? 'selected' : ''}" data-index="${idx}" role="option">
                        <span class="slash-icon">${c.icon}</span>
                        <div class="slash-details">
                            <div class="slash-title-row">
                                <span class="slash-cmd">${c.cmd}</span>
                                <span class="slash-name">${c.name}</span>
                                <span class="slash-badge">${c.badge}</span>
                            </div>
                            <span class="slash-desc">${c.desc}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;

        this.menuEl.querySelectorAll('.slash-item').forEach(el => {
            el.addEventListener('click', () => {
                const idx = Number(el.dataset.index);
                if (this.filteredCommands[idx]) {
                    this.executeCommand(this.filteredCommands[idx]);
                }
            });
        });
    }

    scrollToSelected() {
        const selected = this.menuEl?.querySelector('.slash-item.selected');
        if (selected) {
            selected.scrollIntoView({ block: 'nearest' });
        }
    }

    executeCommand(cmd) {
        const val = this.inputEl.value;
        const lastSlashIndex = val.lastIndexOf('/');
        const remainingText = lastSlashIndex !== -1 ? val.slice(lastSlashIndex + cmd.cmd.length).trim() : '';

        this.close();
        cmd.action(remainingText);
    }

    open() {
        if (!this.menuEl) return;
        this.menuEl.classList.add('visible');
        this.isOpen = true;
    }

    close() {
        if (!this.menuEl) return;
        this.menuEl.classList.remove('visible');
        this.isOpen = false;
    }
}

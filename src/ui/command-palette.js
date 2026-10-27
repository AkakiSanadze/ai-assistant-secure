/**
 * Command Palette Controller (ES Module)
 * Provides Cmd+K / Ctrl+K keyboard shortcut launcher for models, agent modes, and actions.
 */

export class CommandPalette {
    constructor(chatController) {
        this.chatController = chatController;
        this.isOpen = false;
        this.selectedIndex = 0;
        this.filteredCommands = [];
        this.dom = {};
        this.init();
    }

    init() {
        this.createDOM();
        this.bindEvents();
    }

    createDOM() {
        if (document.getElementById('command-palette-backdrop')) return;

        const backdrop = document.createElement('div');
        backdrop.id = 'command-palette-backdrop';
        backdrop.className = 'command-palette-backdrop';
        backdrop.innerHTML = `
            <div class="command-palette-modal" role="dialog" aria-modal="true" aria-label="Command Palette">
                <div class="command-palette-input-wrap">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <input type="text" class="command-palette-input" placeholder="Type a command or search models... (Esc to close)" />
                </div>
                <div class="command-palette-results" role="listbox"></div>
            </div>
        `;
        document.body.appendChild(backdrop);

        this.dom.backdrop = backdrop;
        this.dom.input = backdrop.querySelector('.command-palette-input');
        this.dom.results = backdrop.querySelector('.command-palette-results');
    }

    getCommands() {
        const commands = [
            {
                id: 'mode_chat',
                title: '💬 Switch to Direct Chat Mode',
                badge: 'Mode',
                action: () => this.chatController.setMode && this.chatController.setMode('chat')
            },
            {
                id: 'mode_agent',
                title: '🤖 Switch to Autonomous Agent Mode',
                badge: 'Agent',
                action: () => this.chatController.setMode && this.chatController.setMode('agent')
            },
            {
                id: 'mode_council',
                title: '🏛️ Switch to AI Council Mode',
                badge: 'Council',
                action: () => this.chatController.setMode && this.chatController.setMode('council')
            },
            {
                id: 'action_analyze_tab',
                title: '📄 Read & Analyze Active Webpage',
                badge: 'Tool',
                action: async () => {
                    if (this.chatController.triggerActiveTabAnalysis) {
                        await this.chatController.triggerActiveTabAnalysis();
                    }
                }
            },
            {
                id: 'action_clear_chat',
                title: '🗑️ Clear Chat History',
                badge: 'Chat',
                action: () => this.chatController.clearChat && this.chatController.clearChat()
            },
            {
                id: 'action_export_chat',
                title: '📥 Export Chat to Markdown (.md)',
                badge: 'Export',
                action: () => this.chatController.exportChatAsMarkdown && this.chatController.exportChatAsMarkdown()
            },
            {
                id: 'action_open_options',
                title: '⚙️ Open Options & Settings',
                badge: 'Settings',
                action: () => chrome.runtime.openOptionsPage()
            }
        ];

        // Add available models dynamically
        if (Array.isArray(this.chatController.models)) {
            this.chatController.models.forEach(model => {
                commands.push({
                    id: `model_${model.id}`,
                    title: `⚡ Switch Model: ${model.label}`,
                    badge: 'Model',
                    action: () => {
                        if (this.chatController.selectModel) {
                            this.chatController.selectModel(model.id);
                        }
                    }
                });
            });
        }

        return commands;
    }

    bindEvents() {
        // Global Keyboard Shortcut (Cmd+K or Ctrl+K)
        window.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                this.toggle();
            } else if (e.key === 'Escape' && this.isOpen) {
                this.close();
            }
        });

        // Click outside to close
        this.dom.backdrop.addEventListener('click', (e) => {
            if (e.target === this.dom.backdrop) {
                this.close();
            }
        });

        // Search input
        this.dom.input.addEventListener('input', () => {
            this.renderResults(this.dom.input.value);
        });

        // Keyboard navigation within palette
        this.dom.input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                this.navigate(1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                this.navigate(-1);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                this.executeSelected();
            }
        });
    }

    open() {
        this.isOpen = true;
        this.dom.backdrop.classList.add('open');
        this.dom.input.value = '';
        this.renderResults('');
        setTimeout(() => this.dom.input.focus(), 50);
    }

    close() {
        this.isOpen = false;
        this.dom.backdrop.classList.remove('open');
    }

    toggle() {
        if (this.isOpen) this.close();
        else this.open();
    }

    renderResults(filterQuery) {
        const query = filterQuery.toLowerCase().trim();
        const allCommands = this.getCommands();
        
        this.filteredCommands = allCommands.filter(cmd => {
            return !query || cmd.title.toLowerCase().includes(query) || cmd.badge.toLowerCase().includes(query);
        });

        this.selectedIndex = 0;
        this.dom.results.innerHTML = '';

        if (this.filteredCommands.length === 0) {
            this.dom.results.innerHTML = `<div style="padding: 16px; text-align: center; color: #8b949e; font-size: 13px;">No matching commands found</div>`;
            return;
        }

        this.filteredCommands.forEach((cmd, idx) => {
            const item = document.createElement('div');
            item.className = `command-item ${idx === 0 ? 'selected' : ''}`;
            item.role = 'option';
            item.innerHTML = `
                <span>${cmd.title}</span>
                <span class="command-item-badge">${cmd.badge}</span>
            `;
            item.addEventListener('click', () => {
                this.close();
                cmd.action();
            });
            this.dom.results.appendChild(item);
        });
    }

    navigate(direction) {
        const items = this.dom.results.querySelectorAll('.command-item');
        if (items.length === 0) return;

        items[this.selectedIndex]?.classList.remove('selected');
        this.selectedIndex = (this.selectedIndex + direction + items.length) % items.length;
        items[this.selectedIndex]?.classList.add('selected');
        items[this.selectedIndex]?.scrollIntoView({ block: 'nearest' });
    }

    executeSelected() {
        if (this.filteredCommands.length > 0 && this.filteredCommands[this.selectedIndex]) {
            const cmd = this.filteredCommands[this.selectedIndex];
            this.close();
            cmd.action();
        }
    }
}

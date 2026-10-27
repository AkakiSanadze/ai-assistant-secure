class ModelSelector {
    constructor(selectElement, models, onModelChange, onToggleFavorite) {
        this.selectElement = selectElement;
        this.models = models;
        this.onModelChange = onModelChange;
        this.onToggleFavorite = onToggleFavorite;
        this.isOpen = false;

        // Hide original select
        this.selectElement.style.display = 'none';

        // Create custom UI
        this.container = document.createElement('div');
        this.container.className = 'custom-model-selector';

        this.trigger = document.createElement('div');
        this.trigger.className = 'model-selector-trigger';
        this.trigger.setAttribute('role', 'button');
        this.trigger.setAttribute('tabindex', '0');
        this.trigger.addEventListener('click', () => this.toggle());
        this.trigger.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this.toggle();
            }
        });

        this.dropdown = document.createElement('div');
        this.dropdown.className = 'model-selector-dropdown';

        this.container.appendChild(this.trigger);
        this.container.appendChild(this.dropdown);

        // Insert after the original select
        this.selectElement.parentNode.insertBefore(this.container, this.selectElement.nextSibling);

        // Close on click outside
        document.addEventListener('click', (e) => {
            if (!this.container.contains(e.target)) {
                this.close();
            }
        });

        this.render();
    }

    toggle() {
        if (this.isOpen) {
            this.close();
        } else {
            this.open();
        }
    }

    open() {
        this.isOpen = true;
        this.container.classList.add('open');
        this.dropdown.style.display = 'block';
        this.dropdown.setAttribute('aria-expanded', 'true');
    }

    close() {
        this.isOpen = false;
        this.container.classList.remove('open');
        this.dropdown.style.display = 'none';
        this.dropdown.setAttribute('aria-expanded', 'false');
    }

    selectModel(modelId) {
        this.selectElement.value = modelId;
        // Call the callback directly instead of dispatching event
        if (this.onModelChange) {
            this.onModelChange(modelId);
        }
        this.renderTrigger();
        this.close();
    }

    updateModels(models) {
        this.models = models;
        this.render();
    }

    render() {
        this.renderTrigger();
        this.renderDropdown();
    }

    renderTrigger() {
        const selectedId = this.selectElement.value;
        const selectedModel = this.models.find(m => m.id === selectedId) || this.models[0];

        if (!selectedModel) {
            this.trigger.textContent = 'Select Model';
            return;
        }

        this.trigger.innerHTML = '';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'model-name';
        nameSpan.textContent = selectedModel.label;

        const badgesContainer = document.createElement('div');
        badgesContainer.className = 'model-badges-mini';

        if (selectedModel.visionSupport) {
            badgesContainer.appendChild(this.createIcon('vision', 'Vision Supported'));
        }
        if (selectedModel.thinkSupport) {
            badgesContainer.appendChild(this.createIcon('think', 'Thinking Supported'));
        }
        if (selectedModel.webSearchSupport) {
            badgesContainer.appendChild(this.createIcon('web', 'Web Search Supported'));
        }
        if (selectedModel.isBuiltIn || selectedModel.id === 'gemini-nano' || selectedModel.serverEndpoint === 'chrome://ai') {
            const onDeviceIcon = document.createElement('span');
            onDeviceIcon.className = 'model-badge-icon on-device';
            onDeviceIcon.title = 'On-Device AI (Chrome Built-in)';
            onDeviceIcon.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
            badgesContainer.appendChild(onDeviceIcon);
        }

        const chevron = document.createElement('span');
        chevron.className = 'selector-chevron';
        chevron.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;

        this.trigger.appendChild(nameSpan);
        this.trigger.appendChild(badgesContainer);
        this.trigger.appendChild(chevron);
    }

    renderDropdown() {
        this.dropdown.innerHTML = '';

        if (this.models.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'model-option empty';
            empty.textContent = 'No models configured';
            this.dropdown.appendChild(empty);
            return;
        }

        // Sort models: Favorites first, then preserve original order
        const sortedModels = [...this.models].sort((a, b) => {
            if (a.isFavorite === b.isFavorite) return 0; // Keep original order if both are fav or both are not
            return a.isFavorite ? -1 : 1; // Favorites first
        });

        sortedModels.forEach(model => {
            const option = document.createElement('div');
            option.className = 'model-option';
            if (model.id === this.selectElement.value) {
                option.classList.add('selected');
            }
            if (model.isFavorite) {
                option.classList.add('pinned');
            }

            // Click handler for selection
            option.addEventListener('click', (e) => {
                // Don't select if clicking the pin button
                if (e.target.closest('.model-pin-btn')) return;
                this.selectModel(model.id);
            });

            // Header: Name + Icons + Pin
            const header = document.createElement('div');
            header.className = 'model-option-header';

            const leftGroup = document.createElement('div');
            leftGroup.className = 'model-option-left';
            leftGroup.style.display = 'flex';
            leftGroup.style.alignItems = 'center';
            leftGroup.style.gap = '8px';
            leftGroup.style.flex = '1';

            const name = document.createElement('span');
            name.className = 'model-option-name';
            name.textContent = model.label;

            const badges = document.createElement('div');
            badges.className = 'model-option-badges';

            if (model.visionSupport) badges.appendChild(this.createIcon('vision', 'Vision'));
            if (model.thinkSupport) badges.appendChild(this.createIcon('think', 'Thinking'));
            if (model.webSearchSupport) badges.appendChild(this.createIcon('web', 'Web Search'));
            if (model.webScrapingSupport) badges.appendChild(this.createIcon('scrape', 'Web Scraping'));
            if (model.isBuiltIn || model.id === 'gemini-nano' || model.serverEndpoint === 'chrome://ai') {
                const onDeviceBadge = document.createElement('span');
                onDeviceBadge.className = 'model-badge-icon on-device';
                onDeviceBadge.title = 'On-Device AI (Chrome Built-in)';
                onDeviceBadge.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
                badges.appendChild(onDeviceBadge);
            }

            leftGroup.appendChild(name);
            leftGroup.appendChild(badges);

            // Pin Button
            const pinBtn = document.createElement('button');
            pinBtn.className = `model-pin-btn ${model.isFavorite ? 'active' : ''}`;
            pinBtn.title = model.isFavorite ? 'Unpin model' : 'Pin model';
            pinBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="${model.isFavorite ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"></path></svg>`;
            pinBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.onToggleFavorite) {
                    this.onToggleFavorite(model.id);
                }
            });

            header.appendChild(leftGroup);
            header.appendChild(pinBtn);

            // Meta: Context, Price, etc.
            const meta = document.createElement('div');
            meta.className = 'model-option-meta';

            const details = [];
            if (model.contextSize) {
                details.push(`${this.formatContextSize(model.contextSize)} ctx`);
            }

            // Calculate price display (approximate)
            if (model.isBuiltIn || model.id === 'gemini-nano' || model.serverEndpoint === 'chrome://ai') {
                details.push('Free • On-Device (Chrome AI)');
            } else if (model.promptTokenCost || model.completionTokenCost) {
                const input = model.promptTokenCost || 0;
                const output = model.completionTokenCost || 0;
                details.push(`$${input}/$${output} per 1M`);
            }

            meta.textContent = details.join(' • ');

            option.appendChild(header);
            if (details.length > 0) {
                option.appendChild(meta);
            }

            this.dropdown.appendChild(option);
        });
    }

    createIcon(type, title) {
        const span = document.createElement('span');
        span.className = `model-badge-icon badge-${type}`;
        span.title = title;

        let svg = '';
        switch (type) {
            case 'vision':
                svg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
                break;
            case 'think':
                svg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"></path><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"></path></svg>';
                break;
            case 'web':
                svg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
                break;
            case 'scrape':
                svg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7"></path><line x1="16" y1="5" x2="22" y2="5"></line><line x1="19" y1="2" x2="19" y2="8"></line></svg>';
                break;
        }

        span.innerHTML = svg;
        return span;
    }

    formatContextSize(size) {
        if (size >= 1000000) {
            return (size / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
        } else if (size >= 1000) {
            return (size / 1000).toFixed(0) + 'k';
        }
        return size;
    }
}

// Export for module usage, or attach to window for non-module
if (typeof window !== 'undefined') {
    window.ModelSelector = ModelSelector;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ModelSelector;
}

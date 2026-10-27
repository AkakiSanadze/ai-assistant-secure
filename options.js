// Options page entry point - imports all modules for functionality

document.addEventListener('DOMContentLoaded', async () => {
    // Import all modules
    const { loadModels, handleModelFormSubmission, setupModelFormInteractions, updateApiKeyRequirements } = await import('./model-manager.js');
    const { loadPrompts, handlePromptFormSubmission, exportPrompts, importPrompts, deleteAllPrompts } = await import('./prompt-manager.js');
    const { loadTtsModels, handleTtsModelFormSubmission } = await import('./tts-manager.js');
    const { initializePasswordSection, handlePasswordFormSubmission, handleResetMasterPassword } = await import('./password-manager.js');
    const { initializeModelDragDrop, initializePromptDragDrop, initializeTtsDragDrop } = await import('./drag-drop.js');
    const { exportModels, importModels, deleteAllModels, exportTtsModels, importTtsModels, deleteAllTtsModels } = await import('./export-import.js');
    const { renderActivityLog } = await import('./activity-manager.js');

    // Initialize app
    await loadModels();
    setupModelFormInteractions();
    await loadPrompts();
    await loadTtsModels();
    await renderActivityLog();
    await populateActiveTtsModelRadios();
    loadTheme();
    await initializePasswordSection();

    // Set up event listeners
    const addModelBtn = document.getElementById('add-model-btn');
    const modelForm = document.getElementById('model-form');
    const cancelEditBtn = document.getElementById('cancel-edit-btn');
    const addPromptBtn = document.getElementById('add-prompt-btn');
    const promptForm = document.getElementById('prompt-form');
    const cancelPromptEditBtn = document.getElementById('cancel-prompt-edit-btn');
    const passwordForm = document.getElementById('password-management-form');
    const exportBtn = document.getElementById('export-models-btn');
    const importBtn = document.getElementById('import-models-btn');
    const importInput = document.getElementById('import-models-input');
    const deleteAllBtn = document.getElementById('delete-all-models-btn');
    const exportPromptsBtn = document.getElementById('export-prompts-btn');
    const importPromptsBtn = document.getElementById('import-prompts-btn');
    const importPromptsInput = document.getElementById('import-prompts-input');
    const deleteAllPromptsBtn = document.getElementById('delete-all-prompts-btn');
    const addTtsModelBtn = document.getElementById('add-tts-model-btn');
    const ttsModelForm = document.getElementById('tts-model-form');
    const cancelTtsEditBtn = document.getElementById('cancel-tts-edit-btn');
    const viewHistoryBtn = document.getElementById('view-history-btn');

    // Model form events
    addModelBtn.addEventListener('click', async () => {
        const modelFormContainer = document.getElementById('add-edit-model-form-container');
        modelFormContainer.classList.remove('hidden');
        modelFormContainer.scrollIntoView({ behavior: 'smooth' });
        const formTitle = document.getElementById('form-title');
        formTitle.textContent = 'Add New Model';
        modelForm.reset();
        const modelIdInput = document.getElementById('model-id');
        modelIdInput.value = '';
        if (modelForm.elements['serverEndpoint']) modelForm.elements['serverEndpoint'].disabled = false;
        if (modelForm.elements['apiKey']) modelForm.elements['apiKey'].disabled = false;
        if (modelForm.elements['modelRequestName']) modelForm.elements['modelRequestName'].disabled = false;

        // Reset UI elements
        const testBadge = document.getElementById('test-status-badge');
        if (testBadge) testBadge.style.display = 'none';

        const alertEl = document.getElementById('model-form-alert');
        if (alertEl) {
            alertEl.style.display = 'none';
            alertEl.innerHTML = '';
        }

        document.querySelectorAll('.preset-chip').forEach(c => c.classList.remove('active'));

        const apiKeyInput = document.getElementById('api-key');
        if (apiKeyInput) apiKeyInput.type = 'password';
        const showIcon = document.getElementById('eye-icon-show');
        const hideIcon = document.getElementById('eye-icon-hide');
        if (showIcon && hideIcon) {
            showIcon.style.display = 'block';
            hideIcon.style.display = 'none';
        }

        updateApiKeyRequirements('');

        const { autoResizeTextarea } = await import('./model-manager.js');
        autoResizeTextarea(document.getElementById('system-prompt'));
    });

    cancelEditBtn.addEventListener('click', () => {
        const modelFormContainer = document.getElementById('add-edit-model-form-container');
        modelFormContainer.classList.add('hidden');
        modelForm.reset();
        const alertEl = document.getElementById('model-form-alert');
        if (alertEl) alertEl.style.display = 'none';
        const testBadge = document.getElementById('test-status-badge');
        if (testBadge) testBadge.style.display = 'none';
    });

    modelForm.addEventListener('submit', handleModelFormSubmission);

    // Prompt form events
    addPromptBtn.addEventListener('click', () => {
        const promptFormContainer = document.getElementById('add-edit-prompt-form-container');
        promptFormContainer.classList.remove('hidden');
        promptFormContainer.scrollIntoView({ behavior: 'smooth' });
        const modelFormContainer = document.getElementById('add-edit-model-form-container');
        const promptFormTitle = document.getElementById('prompt-form-title');
        const promptIdInput = document.getElementById('prompt-id');
        promptForm.reset();
        promptIdInput.value = '';
        promptFormTitle.textContent = 'Add New Prompt';
        modelFormContainer.classList.add('hidden');
    });

    cancelPromptEditBtn.addEventListener('click', () => {
        const promptFormContainer = document.getElementById('add-edit-prompt-form-container');
        promptFormContainer.classList.add('hidden');
    });

    promptForm.addEventListener('submit', handlePromptFormSubmission);

    // TTS model events
    addTtsModelBtn.addEventListener('click', async () => {
        const ttsModelFormContainer = document.getElementById('add-edit-tts-model-form-container');
        ttsModelFormContainer.classList.remove('hidden');
        ttsModelFormContainer.scrollIntoView({ behavior: 'smooth' });
        const formTitle = document.getElementById('tts-form-title');
        formTitle.textContent = 'Add New TTS Model';
        ttsModelForm.reset();
        const ttsModelIdInput = document.getElementById('tts-model-id');
        ttsModelIdInput.value = '';
        const { toggleProviderFields } = await import('./tts-manager.js');
        toggleProviderFields('smart-reader-pro');
    });

    const addSrpPresetBtn = document.getElementById('add-srp-preset-btn');
    if (addSrpPresetBtn) {
        addSrpPresetBtn.addEventListener('click', async () => {
            const { addSmartReaderProPresets } = await import('./tts-manager.js');
            await addSmartReaderProPresets();
            await populateActiveTtsModelRadios();
        });
    }

    const ttsProviderSelect = document.getElementById('tts-provider');
    if (ttsProviderSelect) {
        ttsProviderSelect.addEventListener('change', async (e) => {
            const { toggleProviderFields } = await import('./tts-manager.js');
            toggleProviderFields(e.target.value);
        });
    }

    cancelTtsEditBtn.addEventListener('click', () => {
        const ttsModelFormContainer = document.getElementById('add-edit-tts-model-form-container');
        ttsModelFormContainer.classList.add('hidden');
        ttsModelForm.reset();
    });

    ttsModelForm.addEventListener('submit', async (e) => {
        await handleTtsModelFormSubmission(e);
        await populateActiveTtsModelRadios();
    });

    // Password form
    passwordForm.addEventListener('submit', handlePasswordFormSubmission);
    const resetPasswordBtn = document.getElementById('reset-password-btn');
    if (resetPasswordBtn) {
        resetPasswordBtn.addEventListener('click', handleResetMasterPassword);
    }

    // Export/Import models
    exportBtn.addEventListener('click', exportModels);
    importBtn.addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', importModels);
    deleteAllBtn.addEventListener('click', deleteAllModels);

    // Export/Import prompts
    exportPromptsBtn.addEventListener('click', exportPrompts);
    importPromptsBtn.addEventListener('click', () => importPromptsInput.click());
    importPromptsInput.addEventListener('change', importPrompts);
    deleteAllPromptsBtn.addEventListener('click', deleteAllPrompts);

    // Export/Import TTS models
    const exportTtsModelsBtn = document.getElementById('export-tts-models-btn');
    const importTtsModelsBtn = document.getElementById('import-tts-models-btn');
    const importTtsModelsInput = document.getElementById('import-tts-models-input');
    const deleteAllTtsModelsBtn = document.getElementById('delete-all-tts-models-btn');

    exportTtsModelsBtn.addEventListener('click', exportTtsModels);
    importTtsModelsBtn.addEventListener('click', () => importTtsModelsInput.click());
    importTtsModelsInput.addEventListener('change', importTtsModels);
    deleteAllTtsModelsBtn.addEventListener('click', deleteAllTtsModels);

    // View history
    if (viewHistoryBtn) {
        viewHistoryBtn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('history.html') });
        });
    }

    // Initialize drag and drop
    initializeModelDragDrop();
    initializePromptDragDrop();

    // Auto-resize textarea
    const systemPromptTextarea = document.getElementById('system-prompt');
    if (systemPromptTextarea) {
        const { autoResizeTextarea } = await import('./model-manager.js');
        systemPromptTextarea.addEventListener('input', () => {
            autoResizeTextarea(systemPromptTextarea);
        });
    }
    // Theme preference initialization and live updates
    const themeSelect = document.getElementById('theme-preference');
    const applyPref = (pref) => window.applyThemePreference && window.applyThemePreference(document.documentElement, pref || 'system');

    // Read saved preference and apply to Options page
    chrome.storage.local.get('themePreference', (data) => {
        const pref = data.themePreference || 'system';
        if (themeSelect) themeSelect.value = pref;
        applyPref(pref);
    });

    // Save on change and apply immediately
    if (themeSelect) {
        themeSelect.addEventListener('change', (e) => {
            const value = e.target.value;
            chrome.storage.local.set({ themePreference: value });
            applyPref(value);
            // Also update body class for dark theme
            if (value === 'dark') {
                document.body.classList.add('dark-theme');
            } else {
                document.body.classList.remove('dark-theme');
            }
        });
    }

    // Live-update when changed from elsewhere
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.themePreference) {
            const newPref = changes.themePreference.newValue || 'system';
            applyPref(newPref);
            if (themeSelect) themeSelect.value = newPref;
        }
        if (areaName === 'local' && changes.messageFontSize) {
            const newSize = changes.messageFontSize.newValue || 16;
            applyFontSize(newSize);
            if (fontSizeInput) fontSizeInput.value = newSize;
            if (fontSizeValue) fontSizeValue.textContent = newSize + 'px';
        }
        if (areaName === 'local' && changes.ttsModels) {
            populateActiveTtsModelRadios();
        }
    });

    // Font size preference initialization and live updates
    const fontSizeInput = document.getElementById('font-size');
    const fontSizeValue = document.getElementById('font-size-value');
    const applyFontSize = (size) => {
        document.documentElement.style.setProperty('--message-font-size', size + 'px');
    };

    // Read saved font size preference and apply
    chrome.storage.local.get('messageFontSize', (data) => {
        const size = data.messageFontSize || 16;
        if (fontSizeInput) fontSizeInput.value = size;
        if (fontSizeValue) fontSizeValue.textContent = size + 'px';
        applyFontSize(size);
    });

    // Save on change and apply immediately
    if (fontSizeInput) {
        fontSizeInput.addEventListener('input', (e) => {
            const value = parseInt(e.target.value);
            chrome.storage.local.set({ messageFontSize: value });
            applyFontSize(value);
            if (fontSizeValue) fontSizeValue.textContent = value + 'px';
        });
    }

    // Security Settings - Rate Limiting
    const ratelimitEnabled = document.getElementById('ratelimit-enabled');
    const ratelimitApiCalls = document.getElementById('ratelimit-api-calls');
    const ratelimitApiValue = document.getElementById('ratelimit-api-value');
    const ratelimitGlobal = document.getElementById('ratelimit-global');
    const ratelimitGlobalValue = document.getElementById('ratelimit-global-value');
    const ratelimitWebsearch = document.getElementById('ratelimit-websearch');
    const ratelimitWebsearchValue = document.getElementById('ratelimit-websearch-value');
    const ratelimitTts = document.getElementById('ratelimit-tts');
    const ratelimitTtsValue = document.getElementById('ratelimit-tts-value');
    const resetSecurityDefaultsBtn = document.getElementById('reset-security-defaults-btn');
    const enableSuggestedQuestions = document.getElementById('enable-suggested-questions');
    const autoReadTts = document.getElementById('auto-read-tts');

    // Load general settings
    chrome.storage.local.get(['ratelimitEnabled', 'ratelimitApiCalls', 'ratelimitGlobal', 'ratelimitWebsearch', 'ratelimitTts', 'enableSuggestedQuestions', 'autoReadTts'], (data) => {
        if (ratelimitEnabled) ratelimitEnabled.checked = data.ratelimitEnabled !== false; // Default: enabled
        if (enableSuggestedQuestions) enableSuggestedQuestions.checked = data.enableSuggestedQuestions !== false; // Default: enabled
        if (autoReadTts) autoReadTts.checked = !!data.autoReadTts;

        const apiCalls = data.ratelimitApiCalls || 20;
        const global = data.ratelimitGlobal || 100;
        const websearch = data.ratelimitWebsearch || 5;
        const tts = data.ratelimitTts || 10;

        if (ratelimitApiCalls) ratelimitApiCalls.value = apiCalls;
        if (ratelimitApiValue) ratelimitApiValue.textContent = apiCalls;

        if (ratelimitGlobal) ratelimitGlobal.value = global;
        if (ratelimitGlobalValue) ratelimitGlobalValue.textContent = global;

        if (ratelimitWebsearch) ratelimitWebsearch.value = websearch;
        if (ratelimitWebsearchValue) ratelimitWebsearchValue.textContent = websearch;

        if (ratelimitTts) ratelimitTts.value = tts;
        if (ratelimitTtsValue) ratelimitTtsValue.textContent = tts;
    });

    // Save rate limiting settings
    if (ratelimitEnabled) {
        ratelimitEnabled.addEventListener('change', async (e) => {
            await chrome.storage.local.set({ ratelimitEnabled: e.target.checked });
            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
        });
    }

    if (enableSuggestedQuestions) {
        enableSuggestedQuestions.addEventListener('change', async (e) => {
            await chrome.storage.local.set({ enableSuggestedQuestions: e.target.checked });
        });
    }

    if (autoReadTts) {
        autoReadTts.addEventListener('change', async (e) => {
            await chrome.storage.local.set({ autoReadTts: e.target.checked });
        });
    }

    // Storage listener to sync autoReadTts if changed elsewhere
    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace === 'local' && changes.autoReadTts && autoReadTts) {
            autoReadTts.checked = !!changes.autoReadTts.newValue;
        }
    });

    if (ratelimitApiCalls) {
        ratelimitApiCalls.addEventListener('input', async (e) => {
            const value = parseInt(e.target.value);
            await chrome.storage.local.set({ ratelimitApiCalls: value });
            if (ratelimitApiValue) ratelimitApiValue.textContent = value;
            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
        });
    }

    if (ratelimitGlobal) {
        ratelimitGlobal.addEventListener('input', async (e) => {
            const value = parseInt(e.target.value);
            await chrome.storage.local.set({ ratelimitGlobal: value });
            if (ratelimitGlobalValue) ratelimitGlobalValue.textContent = value;
            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
        });
    }

    if (ratelimitWebsearch) {
        ratelimitWebsearch.addEventListener('input', async (e) => {
            const value = parseInt(e.target.value);
            await chrome.storage.local.set({ ratelimitWebsearch: value });
            if (ratelimitWebsearchValue) ratelimitWebsearchValue.textContent = value;
            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
        });
    }

    if (ratelimitTts) {
        ratelimitTts.addEventListener('input', async (e) => {
            const value = parseInt(e.target.value);
            await chrome.storage.local.set({ ratelimitTts: value });
            if (ratelimitTtsValue) ratelimitTtsValue.textContent = value;
            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
        });
    }

    // Reset security settings to defaults
    if (resetSecurityDefaultsBtn) {
        resetSecurityDefaultsBtn.addEventListener('click', async () => {
            const defaults = {
                ratelimitEnabled: true,
                ratelimitApiCalls: 20,
                ratelimitGlobal: 100,
                ratelimitWebsearch: 5,
                ratelimitTts: 10
            };

            await chrome.storage.local.set(defaults);

            // Update UI
            if (ratelimitEnabled) ratelimitEnabled.checked = defaults.ratelimitEnabled;
            if (ratelimitApiCalls) ratelimitApiCalls.value = defaults.ratelimitApiCalls;
            if (ratelimitApiValue) ratelimitApiValue.textContent = defaults.ratelimitApiCalls;
            if (ratelimitGlobal) ratelimitGlobal.value = defaults.ratelimitGlobal;
            if (ratelimitGlobalValue) ratelimitGlobalValue.textContent = defaults.ratelimitGlobal;
            if (ratelimitWebsearch) ratelimitWebsearch.value = defaults.ratelimitWebsearch;
            if (ratelimitWebsearchValue) ratelimitWebsearchValue.textContent = defaults.ratelimitWebsearch;
            if (ratelimitTts) ratelimitTts.value = defaults.ratelimitTts;
            if (ratelimitTtsValue) ratelimitTtsValue.textContent = defaults.ratelimitTts;

            chrome.runtime.sendMessage({ type: 'UPDATE_SECURITY_SETTINGS' });
            alert('Security settings have been reset to defaults!');
        });
    }
});

// Add theme listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'APPLY_THEME') {
        const newTheme = message.payload.theme;
        if (newTheme === 'dark') {
            document.body.classList.add('dark-theme');
        } else {
            document.body.classList.remove('dark-theme');
        }
    }
});

// Load theme from storage
function loadTheme() {
    chrome.storage.local.get('themePreference', (data) => {
        if (chrome.runtime.lastError) {
            console.error('Error loading theme:', chrome.runtime.lastError);
            return;
        }
        const pref = data.themePreference || 'system';
        // Apply theme preference
        window.applyThemePreference && window.applyThemePreference(document.documentElement, pref);

        // Set body class for backward compatibility
        if (pref === 'dark') {
            document.body.classList.add('dark-theme');
        } else {
            document.body.classList.remove('dark-theme');
        }
    });
}

async function populateActiveTtsModelRadios() {
    const result = await chrome.storage.local.get('ttsModels');
    const ttsModels = result.ttsModels || [];
    const radiosContainer = document.getElementById('active-tts-model-radios');
    radiosContainer.innerHTML = '';

    if (ttsModels.length === 0) {
        radiosContainer.innerHTML = '<p>No TTS models configured.</p>';
        return;
    }

    ttsModels.forEach(model => {
        const label = document.createElement('label');
        label.className = 'radio-label';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'active-tts-model';
        input.value = model.id;
        input.checked = model.isDefault;
        input.addEventListener('change', async () => {
            // Set this model as default
            const updatedModels = ttsModels.map(m => ({ ...m, isDefault: m.id === model.id }));
            await chrome.storage.local.set({ ttsModels: updatedModels });
            // Reload TTS models to update UI
            const { loadTtsModels } = await import('./tts-manager.js');
            loadTtsModels();
            populateActiveTtsModelRadios();
        });
        label.appendChild(input);
        label.appendChild(document.createTextNode(model.label));
        radiosContainer.appendChild(label);
    });
}
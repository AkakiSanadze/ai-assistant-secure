// Model management functionality

let models = [];
let editingModelId = null;

// Provider Presets Definition
const PROVIDER_PRESETS = {
    'mlx': {
        label: 'MLX - Qwen3 4B Thinking (Local)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/Qwen3-4B-Thinking-2507-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: true,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'mlx-instruct': {
        label: 'MLX - Qwen3 4B Instruct (Fast)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/Qwen3-4B-Instruct-2507-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: false,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'mlx-lfm': {
        label: 'MLX - LFM 2.5 1.2B (Ultra Fast)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/LFM2.5-1.2B-Instruct-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: false,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'mlx-qwen15b': {
        label: 'MLX - Qwen 2.5 1.5B (Georgian & Fast)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/Qwen2.5-1.5B-Instruct-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: false,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'mlx-llama3b': {
        label: 'MLX - Llama 3.2 3B (Smart & Balanced)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/Llama-3.2-3B-Instruct-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: false,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'mlx-gemma': {
        label: 'MLX - Gemma 2 2B (Google DeepMind)',
        endpoint: 'http://localhost:8080/v1/chat/completions',
        modelRequestName: 'mlx-community/gemma-2-2b-it-4bit',
        apiKeyRequired: false,
        contextSize: 4096,
        maxCompletionTokens: 2048,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: false,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'lm-studio': {
        label: 'LM Studio - Local',
        endpoint: 'http://localhost:1235/v1/chat/completions',
        apiKeyRequired: false,
        contextSize: 131072,
        maxCompletionTokens: 4096,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: true,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'ollama': {
        label: 'Ollama - Local',
        endpoint: 'http://localhost:11434/v1/chat/completions',
        apiKeyRequired: false,
        contextSize: 131072,
        maxCompletionTokens: 4096,
        promptTokenCost: 0,
        completionTokenCost: 0,
        thinkSupport: true,
        visionSupport: false,
        webSearchSupport: false,
        webScrapingSupport: false
    },
    'openai': {
        label: 'OpenAI - GPT-4o',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        modelRequestName: 'gpt-4o',
        apiKeyRequired: true,
        contextSize: 128000,
        maxCompletionTokens: 4096,
        promptTokenCost: 2.50,
        completionTokenCost: 10.00,
        thinkSupport: false,
        visionSupport: true
    },
    'openrouter': {
        label: 'OpenRouter - Auto',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        modelRequestName: 'auto',
        apiKeyRequired: true,
        contextSize: 131072,
        maxCompletionTokens: 4096,
        promptTokenCost: 1.00,
        completionTokenCost: 3.00,
        thinkSupport: true,
        visionSupport: true
    },
    'venice': {
        label: 'Venice AI',
        endpoint: 'https://api.venice.ai/api/v1/chat/completions',
        modelRequestName: 'default',
        apiKeyRequired: true,
        contextSize: 1000000,
        maxCompletionTokens: 8192,
        promptTokenCost: 0.20,
        completionTokenCost: 0.50,
        thinkSupport: true,
        visionSupport: true
    },
    'groq': {
        label: 'Groq - Fast',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        modelRequestName: 'llama-3.3-70b-versatile',
        apiKeyRequired: true,
        contextSize: 128000,
        maxCompletionTokens: 4096,
        promptTokenCost: 0.59,
        completionTokenCost: 0.79,
        thinkSupport: true,
        visionSupport: false
    },
    'custom': {
        label: '',
        endpoint: '',
        apiKeyRequired: true,
        contextSize: '',
        maxCompletionTokens: '',
        promptTokenCost: '',
        completionTokenCost: '',
        thinkSupport: false,
        visionSupport: false
    }
};

// Check if an endpoint is local (LM Studio, Ollama, localhost, etc.)
function isLocalEndpoint(urlStr) {
    if (!urlStr) return false;
    try {
        const parsed = new URL(urlStr);
        const host = parsed.hostname.toLowerCase();
        return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.startsWith('192.168.') || host.startsWith('10.') || host === '[::1]' || host.endsWith('.local');
    } catch {
        return false;
    }
}

// Normalize chat completions endpoint
function normalizeChatEndpoint(urlStr) {
    if (!urlStr) return urlStr;
    let url = urlStr.trim();
    if (url.endsWith('/chat/completions')) return url;
    if (url.endsWith('/v1') || url.endsWith('/v1/')) {
        return url.replace(/\/+$/, '') + '/chat/completions';
    }
    if (/:(1234|1235|11434|8080)\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/chat/completions';
    }
    if (/^https?:\/\/[^/]+:\d+\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/chat/completions';
    }
    return url;
}

// Normalize models listing endpoint
function normalizeModelsEndpoint(urlStr) {
    if (!urlStr) return urlStr;
    let url = urlStr.trim();
    if (url.endsWith('/models')) return url;
    if (url.includes('/chat/completions')) {
        return url.replace('/chat/completions', '/models');
    }
    if (url.endsWith('/v1') || url.endsWith('/v1/')) {
        return url.replace(/\/+$/, '') + '/models';
    }
    if (/:(1234|1235|11434|8080)\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/models';
    }
    if (/^https?:\/\/[^/]+:\d+\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/models';
    }
    return url.replace(/\/+$/, '') + '/models';
}

function getCounterpartLocalPortUrl(urlStr) {
    try {
        const url = new URL(urlStr);
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
            if (url.port === '1234') {
                url.port = '1235';
                return { altUrl: url.toString(), altPort: 1235, origPort: 1234 };
            }
            if (url.port === '1235') {
                url.port = '1234';
                return { altUrl: url.toString(), altPort: 1234, origPort: 1235 };
            }
        }
    } catch (_) {}
    return null;
}

async function detectActiveLMStudioPort() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'DETECT_ACTIVE_LMSTUDIO_PORT' });
        if (response && response.port) {
            return response.port;
        }
    } catch (_) {}
    return 1235;
}

// Function to generate a unique ID (cryptographically secure)
function generateId() {
    const randomBytes = new Uint8Array(8);
    crypto.getRandomValues(randomBytes);
    return '_' + Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Function to remove duplicates
function removeDuplicateModels(modelsList) {
    const uniqueIds = new Set();
    const uniqueModels = [];

    for (const model of modelsList) {
        if (!uniqueIds.has(model.id)) {
            uniqueIds.add(model.id);
            uniqueModels.push(model);
        } else {
            console.warn(`Duplicate model found with ID: ${model.id}, Label: ${model.label}`);
        }
    }

    return uniqueModels;
}

// Form Alert Helpers
function showFormAlert(message, type = 'error') {
    const alertEl = document.getElementById('model-form-alert');
    if (!alertEl) return;
    alertEl.className = `form-inline-alert ${type}`;
    alertEl.innerHTML = message;
    alertEl.style.display = 'block';
    alertEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearFormAlert() {
    const alertEl = document.getElementById('model-form-alert');
    if (alertEl) {
        alertEl.style.display = 'none';
        alertEl.innerHTML = '';
        alertEl.className = 'form-inline-alert';
    }
}

// Update API Key requirement indicator depending on endpoint
function updateApiKeyRequirements(endpointUrl) {
    const isLocal = isLocalEndpoint(endpointUrl);
    const apiKeyLabel = document.getElementById('api-key-label');
    const apiKeyHint = document.getElementById('api-key-hint');
    const apiKeyInput = document.getElementById('api-key');

    if (apiKeyLabel) {
        apiKeyLabel.textContent = isLocal ? 'API Key (Optional for Local):' : 'API Key*:';
    }
    if (apiKeyHint) {
        apiKeyHint.textContent = isLocal ? 'Optional for local servers (MLX, LM Studio, Ollama). Leave blank if not required.' : 'Required for cloud AI providers.';
    }
    if (apiKeyInput) {
        apiKeyInput.placeholder = isLocal ? 'Not needed (leave blank for local)' : 'Enter your API key';
    }
}

// Load and display models
async function loadModels() {
    try {
        const result = await chrome.storage.local.get([
            'models', 
            'mlxModelInitialized', 
            'mlxInstructModelInitialized',
            'mlxLfmInitialized',
            'mlxQwen15bInitialized',
            'mlxLlama3bInitialized',
            'mlxGemmaInitialized'
        ]);
        let modelsList = result.models || [];

        // Remove duplicate models to ensure data integrity
        modelsList = removeDuplicateModels(modelsList);

        // Migration: Remove any stored Gemini Nano / Chrome AI models
        const hadNano = modelsList.some(m => m.id === 'gemini-nano' || m.serverEndpoint === 'chrome://ai');
        if (hadNano) {
            modelsList = modelsList.filter(m => m.id !== 'gemini-nano' && m.serverEndpoint !== 'chrome://ai');
            if (modelsList.length > 0 && !modelsList.some(m => m.isDefault)) {
                modelsList[0].isDefault = true;
            }
        }

        // Initialize MLX Thinking model if not present or initialized yet
        if (!result.mlxModelInitialized) {
            const hasMlx = modelsList.some(m => m.id === 'mlx-qwen3-4b-thinking' || (m.modelRequestName === 'mlx-community/Qwen3-4B-Thinking-2507-4bit' && m.serverEndpoint && m.serverEndpoint.includes('8080')));
            if (!hasMlx) {
                modelsList.push({
                    id: 'mlx-qwen3-4b-thinking',
                    label: 'MLX - Qwen3 4B Thinking (Local)',
                    modelRequestName: 'mlx-community/Qwen3-4B-Thinking-2507-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: true,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: modelsList.length === 0
                });
            }
            await chrome.storage.local.set({ mlxModelInitialized: true });
        }

        // Initialize MLX Instruct (Fast) model if not present or initialized yet
        if (!result.mlxInstructModelInitialized) {
            const hasMlxInstruct = modelsList.some(m => m.id === 'mlx-qwen3-4b-instruct' || (m.modelRequestName === 'mlx-community/Qwen3-4B-Instruct-2507-4bit' && m.serverEndpoint && m.serverEndpoint.includes('8080')));
            if (!hasMlxInstruct) {
                modelsList.push({
                    id: 'mlx-qwen3-4b-instruct',
                    label: 'MLX - Qwen3 4B Instruct (Fast)',
                    modelRequestName: 'mlx-community/Qwen3-4B-Instruct-2507-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: false,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: false
                });
            }
            await chrome.storage.local.set({ mlxInstructModelInitialized: true });
        }

        // Initialize MLX LFM 2.5 1.2B (Ultra Fast) if not present
        if (!result.mlxLfmInitialized) {
            const hasLfm = modelsList.some(m => m.id === 'mlx-lfm2.5-1.2b-instruct' || m.modelRequestName === 'mlx-community/LFM2.5-1.2B-Instruct-4bit');
            if (!hasLfm) {
                modelsList.push({
                    id: 'mlx-lfm2.5-1.2b-instruct',
                    label: 'MLX - LFM 2.5 1.2B (Ultra Fast)',
                    modelRequestName: 'mlx-community/LFM2.5-1.2B-Instruct-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: false,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: false
                });
            }
            await chrome.storage.local.set({ mlxLfmInitialized: true });
        }

        // Initialize MLX Qwen 2.5 1.5B (Georgian & Fast) if not present
        if (!result.mlxQwen15bInitialized) {
            const hasQwen15 = modelsList.some(m => m.id === 'mlx-qwen2.5-1.5b-instruct' || m.modelRequestName === 'mlx-community/Qwen2.5-1.5B-Instruct-4bit');
            if (!hasQwen15) {
                modelsList.push({
                    id: 'mlx-qwen2.5-1.5b-instruct',
                    label: 'MLX - Qwen 2.5 1.5B (Georgian & Fast)',
                    modelRequestName: 'mlx-community/Qwen2.5-1.5B-Instruct-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: false,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: false
                });
            }
            await chrome.storage.local.set({ mlxQwen15bInitialized: true });
        }

        // Initialize MLX Llama 3.2 3B (Smart & Balanced) if not present
        if (!result.mlxLlama3bInitialized) {
            const hasLlama3 = modelsList.some(m => m.id === 'mlx-llama3.2-3b-instruct' || m.modelRequestName === 'mlx-community/Llama-3.2-3B-Instruct-4bit');
            if (!hasLlama3) {
                modelsList.push({
                    id: 'mlx-llama3.2-3b-instruct',
                    label: 'MLX - Llama 3.2 3B (Smart & Balanced)',
                    modelRequestName: 'mlx-community/Llama-3.2-3B-Instruct-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: false,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: false
                });
            }
            await chrome.storage.local.set({ mlxLlama3bInitialized: true });
        }

        // Initialize MLX Gemma 2 2B (Google DeepMind) if not present
        if (!result.mlxGemmaInitialized) {
            const hasGemma = modelsList.some(m => m.id === 'mlx-gemma-2-2b-it' || m.modelRequestName === 'mlx-community/gemma-2-2b-it-4bit');
            if (!hasGemma) {
                modelsList.push({
                    id: 'mlx-gemma-2-2b-it',
                    label: 'MLX - Gemma 2 2B (Google DeepMind)',
                    modelRequestName: 'mlx-community/gemma-2-2b-it-4bit',
                    serverEndpoint: 'http://localhost:8080/v1/chat/completions',
                    apiKey: '',
                    contextSize: 4096,
                    maxCompletionTokens: 2048,
                    promptTokenCost: 0,
                    completionTokenCost: 0,
                    temperature: 0.7,
                    topP: 0.9,
                    topK: 40,
                    systemPrompt: 'You are a helpful assistant.',
                    visionSupport: false,
                    thinkSupport: false,
                    webSearchSupport: false,
                    webScrapingSupport: false,
                    webSearchPrice: 10,
                    webScrapingPrice: 10,
                    isDefault: false
                });
            }
            await chrome.storage.local.set({ mlxGemmaInitialized: true });
        }

        // Auto-heal existing stored models on port 8080 with safe memory limits for 8 GB M1
        modelsList.forEach(m => {
            if (m.serverEndpoint && m.serverEndpoint.includes('8080')) {
                if (Number(m.maxCompletionTokens) > 2048) m.maxCompletionTokens = 2048;
                if (Number(m.contextSize) > 4096) m.contextSize = 4096;
            }
        });

        // Save the cleaned list back to storage
        await chrome.storage.local.set({ models: modelsList });

        models = modelsList;
        const modelsListDiv = document.getElementById('models-list');
        modelsListDiv.innerHTML = ''; // Clear current list

        if (models.length === 0) {
            modelsListDiv.innerHTML = '<p>No models configured yet.</p>';
            return;
        }

        models.forEach(model => {
            const modelItem = document.createElement('div');
            modelItem.classList.add('model-item');
            modelItem.dataset.id = model.id;
            modelItem.setAttribute('draggable', 'true');

            const dragHandle = document.createElement('div');
            dragHandle.classList.add('drag-handle');
            dragHandle.innerHTML = '&#x2630;'; // Hamburger icon for dragging

            const labelSpan = document.createElement('span');
            labelSpan.classList.add('model-item-label');
            labelSpan.textContent = model.label;
            if (model.isDefault) {
                labelSpan.textContent += ' (Default)';
            }

            const actionsDiv = document.createElement('div');
            actionsDiv.classList.add('model-item-actions');

            const editBtn = document.createElement('button');
            editBtn.textContent = 'Edit';
            editBtn.classList.add('edit-model-btn');
            editBtn.addEventListener('click', () => handleEditModel(model));

            const duplicateBtn = document.createElement('button');
            duplicateBtn.textContent = 'Duplicate';
            duplicateBtn.classList.add('duplicate-model-btn');
            duplicateBtn.addEventListener('click', () => handleDuplicateModel(model.id));

            const deleteBtn = document.createElement('button');
            deleteBtn.textContent = 'Delete';
            deleteBtn.classList.add('delete-model-btn');
            deleteBtn.addEventListener('click', () => handleDeleteModel(model.id));

            actionsDiv.appendChild(editBtn);
            actionsDiv.appendChild(duplicateBtn);
            actionsDiv.appendChild(deleteBtn);
            modelItem.appendChild(dragHandle);
            modelItem.appendChild(labelSpan);
            modelItem.appendChild(actionsDiv);
            modelsListDiv.appendChild(modelItem);
        });
    } catch (error) {
        console.error('Error loading models:', error);
        const modelsListDiv = document.getElementById('models-list');
        modelsListDiv.innerHTML = '<p>Error loading models. Please refresh the page.</p>';
    }
}

async function handleEditModel(model) {
    try {
        const { getCryptoUtils } = await import('./crypto-manager-options.js');
        const localCryptoUtils = await getCryptoUtils();
        if (!localCryptoUtils) {
            alert('Master password is required to edit a model.');
            return;
        }

        const modelFormContainer = document.getElementById('add-edit-model-form-container');
        modelFormContainer.classList.remove('hidden');
        modelFormContainer.scrollIntoView({ behavior: 'smooth' });
        const formTitle = document.getElementById('form-title');
        formTitle.textContent = 'Edit Model';

        editingModelId = model.id;
        clearFormAlert();

        // Reset test status badge
        const badge = document.getElementById('test-status-badge');
        if (badge) badge.style.display = 'none';

        // Clear preset chip selection
        document.querySelectorAll('.preset-chip').forEach(c => c.classList.remove('active'));

        let decryptedApiKey = '';
        if (model.apiKey) {
            try {
                decryptedApiKey = await localCryptoUtils.decryptApiKey(model.apiKey);
                if (decryptedApiKey === 'not-needed') {
                    decryptedApiKey = '';
                }
            } catch (decryptionError) {
                console.warn(`Could not decrypt API key for model "${model.label}". It is likely corrupted. Please re-enter and save.`);
            }
        }

        const modelForm = document.getElementById('model-form');
        modelForm.elements['model-id'].value = model.id;
        modelForm.elements['label'].value = model.label || '';
        modelForm.elements['modelRequestName'].value = model.modelRequestName || '';
        modelForm.elements['serverEndpoint'].value = model.serverEndpoint || '';
        modelForm.elements['contextSize'].value = model.contextSize || '';
        modelForm.elements['maxCompletionTokens'].value = model.maxCompletionTokens || '';
        modelForm.elements['promptTokenCost'].value = model.promptTokenCost !== undefined && model.promptTokenCost !== null ? model.promptTokenCost : '';
        modelForm.elements['completionTokenCost'].value = model.completionTokenCost !== undefined && model.completionTokenCost !== null ? model.completionTokenCost : '';
        modelForm.elements['temperature'].value = model.temperature !== undefined ? model.temperature : '';
        modelForm.elements['topP'].value = model.topP !== undefined ? model.topP : '';
        modelForm.elements['topK'].value = model.topK !== undefined ? model.topK : '';
        modelForm.elements['apiKey'].value = decryptedApiKey;
        modelForm.elements['systemPrompt'].value = model.systemPrompt || '';
        autoResizeTextarea(document.getElementById('system-prompt'));
        modelForm.elements['visionSupport'].checked = !!model.visionSupport;
        modelForm.elements['thinkSupport'].checked = !!model.thinkSupport;
        modelForm.elements['webSearchSupport'].checked = !!model.webSearchSupport;
        modelForm.elements['webScrapingSupport'].checked = !!model.webScrapingSupport;
        modelForm.elements['webSearchPrice'].value = model.webSearchPrice !== undefined && model.webSearchPrice !== null ? model.webSearchPrice : 10;
        modelForm.elements['webScrapingPrice'].value = model.webScrapingPrice !== undefined && model.webScrapingPrice !== null ? model.webScrapingPrice : 10;
        modelForm.elements['isDefault'].checked = !!model.isDefault;

        updateApiKeyRequirements(model.serverEndpoint);
    } catch (error) {
        console.error('Error in handleEditModel:', error);
        alert('An error occurred while trying to edit the model. Please check the console for details.');
    }
}

// Handle Duplicate Model
async function handleDuplicateModel(modelIdToDuplicate) {
    const result = await chrome.storage.local.get('models');
    let modelsList = result.models || [];

    // Clean up duplicates before proceeding
    modelsList = removeDuplicateModels(modelsList);

    const modelToDuplicate = modelsList.find(model => model.id === modelIdToDuplicate);

    if (modelToDuplicate) {
        const duplicatedModel = {
            id: generateId(), // New ID
            label: `${modelToDuplicate.label} (Copy)`,
            modelRequestName: modelToDuplicate.modelRequestName,
            serverEndpoint: modelToDuplicate.serverEndpoint,
            contextSize: modelToDuplicate.contextSize,
            maxCompletionTokens: modelToDuplicate.maxCompletionTokens,
            promptTokenCost: modelToDuplicate.promptTokenCost,
            completionTokenCost: modelToDuplicate.completionTokenCost,
            temperature: modelToDuplicate.temperature,
            topP: modelToDuplicate.topP,
            topK: modelToDuplicate.topK,
            apiKey: modelToDuplicate.apiKey, // Copy encrypted key
            systemPrompt: modelToDuplicate.systemPrompt,
            visionSupport: modelToDuplicate.visionSupport,
            thinkSupport: modelToDuplicate.thinkSupport,
            webSearchSupport: modelToDuplicate.webSearchSupport,
            webScrapingSupport: modelToDuplicate.webScrapingSupport,
            webSearchPrice: modelToDuplicate.webSearchPrice !== undefined && modelToDuplicate.webSearchPrice !== null ? modelToDuplicate.webSearchPrice : 10,
            webScrapingPrice: modelToDuplicate.webScrapingPrice !== undefined && modelToDuplicate.webScrapingPrice !== null ? modelToDuplicate.webScrapingPrice : 10,
            isDefault: false // Never default
        };

        // Insert the duplicated model right after the original one
        const originalIndex = modelsList.findIndex(model => model.id === modelIdToDuplicate);
        if (originalIndex !== -1) {
            modelsList.splice(originalIndex + 1, 0, duplicatedModel);
        } else {
            modelsList.push(duplicatedModel); // Fallback
        }

        await chrome.storage.local.set({ models: modelsList });
        loadModels();
    }
}

// Handle Delete Model
async function handleDeleteModel(modelIdToDelete) {
    if (!confirm('Are you sure you want to delete this model?')) {
        return;
    }
    const result = await chrome.storage.local.get('models');
    let modelsList = result.models || [];

    // Clean up duplicates before proceeding
    modelsList = removeDuplicateModels(modelsList);

    const modelToDelete = modelsList.find(m => m.id === modelIdToDelete);
    const updatedModels = modelsList.filter(model => model.id !== modelIdToDelete);

    // If the deleted model was default and there are other models, set the first one as default
    if (modelToDelete && modelToDelete.isDefault && updatedModels.length > 0) {
        updatedModels[0].isDefault = true;
    }

    await chrome.storage.local.set({ models: updatedModels });
    loadModels();
}

// Input validation functions
function validateModelInput(label, modelRequestName, serverEndpoint, apiKey, systemPrompt, contextSize, maxCompletionTokens, promptTokenCost, completionTokenCost, temperature, topP, topK) {
    const errors = [];

    // Label validation
    if (!label || label.trim().length === 0) {
        errors.push('Model label is required.');
    } else if (label.length > 100) {
        errors.push('Model label must be less than 100 characters.');
    }

    // Model request name validation
    if (!modelRequestName || modelRequestName.trim().length === 0) {
        errors.push('Model request name is required.');
    } else if (modelRequestName.length > 200) {
        errors.push('Model request name must be less than 200 characters.');
    }

    // Server endpoint validation
    if (!serverEndpoint || serverEndpoint.trim().length === 0) {
        errors.push('Server endpoint is required.');
    } else {
        try {
            new URL(serverEndpoint);
        } catch {
            errors.push('Server endpoint must be a valid URL.');
        }
    }

    // API key validation: optional for local endpoints
    const isLocal = isLocalEndpoint(serverEndpoint);
    if (!isLocal && (!apiKey || apiKey.trim().length === 0)) {
        errors.push('API key is required for cloud providers.');
    } else if (apiKey && apiKey.length > 1000) {
        errors.push('API key must be less than 1000 characters.');
    }

    // Context size validation
    if (contextSize && (isNaN(contextSize) || contextSize < 1)) {
        errors.push('Context size must be a number greater than 0.');
    }

    // Max Completion Tokens validation
    if (maxCompletionTokens && (isNaN(maxCompletionTokens) || maxCompletionTokens < 1)) {
        errors.push('Max output tokens must be a number greater than 0.');
    }

    // Token cost validation
    if (promptTokenCost && (isNaN(promptTokenCost) || promptTokenCost < 0)) {
        errors.push('Prompt token cost must be a non-negative number.');
    }
    if (completionTokenCost && (isNaN(completionTokenCost) || completionTokenCost < 0)) {
        errors.push('Completion token cost must be a non-negative number.');
    }

    // Temperature validation
    if (temperature !== undefined && temperature !== null && temperature !== '') {
        const temp = parseFloat(temperature);
        if (isNaN(temp) || temp < 0 || temp > 2) {
            errors.push('Temperature must be between 0.0 and 2.0.');
        }
    }

    // Top P validation
    if (topP !== undefined && topP !== null && topP !== '') {
        const topPVal = parseFloat(topP);
        if (isNaN(topPVal) || topPVal < 0 || topPVal > 1) {
            errors.push('Top P must be between 0.0 and 1.0.');
        }
    }

    // Top K validation
    if (topK !== undefined && topK !== null && topK !== '') {
        const topKVal = parseInt(topK, 10);
        if (isNaN(topKVal) || topKVal < 0) {
            errors.push('Top K must be a non-negative integer.');
        }
    }

    return errors;
}

// Sanitize input to prevent injection
function sanitizeInput(input) {
    if (typeof input !== 'string') return input;
    return input.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/on\w+\s*=/gi, '');
}

// Handle form submission (Add/Edit Model)
async function handleModelFormSubmission(event) {
    event.preventDefault();
    clearFormAlert();

    const modelForm = document.getElementById('model-form');
    const formData = new FormData(modelForm);
    const modelId = formData.get('model-id');

    // Sanitize inputs
    const label = sanitizeInput(formData.get('label'));
    const modelRequestName = sanitizeInput(formData.get('modelRequestName'));
    const rawServerEndpoint = sanitizeInput(formData.get('serverEndpoint'));
    const serverEndpoint = normalizeChatEndpoint(rawServerEndpoint);
    const apiKey = sanitizeInput(formData.get('apiKey'));
    const systemPrompt = sanitizeInput(formData.get('systemPrompt'));
    const contextSize = formData.get('contextSize') ? parseInt(formData.get('contextSize'), 10) : null;
    const maxCompletionTokens = formData.get('maxCompletionTokens') ? parseInt(formData.get('maxCompletionTokens'), 10) : null;
    const promptTokenCost = formData.get('promptTokenCost') ? parseFloat(formData.get('promptTokenCost')) : 0;
    const completionTokenCost = formData.get('completionTokenCost') ? parseFloat(formData.get('completionTokenCost')) : 0;
    const temperature = formData.get('temperature') ? parseFloat(formData.get('temperature')) : undefined;
    const topP = formData.get('topP') ? parseFloat(formData.get('topP')) : undefined;
    const topK = formData.get('topK') ? parseInt(formData.get('topK'), 10) : undefined;

    // Validate inputs
    const validationErrors = validateModelInput(label, modelRequestName, serverEndpoint, apiKey, systemPrompt, contextSize, maxCompletionTokens, promptTokenCost, completionTokenCost, temperature, topP, topK);
    if (validationErrors.length > 0) {
        showFormAlert(`<strong>Please fix the following:</strong><br>• ${validationErrors.join('<br>• ')}`, 'error');
        return;
    }

    const { getCryptoUtils } = await import('./crypto-manager-options.js');
    const localCryptoUtils = await getCryptoUtils();
    if (!localCryptoUtils) {
        showFormAlert('Master password is required to encrypt and save models.', 'error');
        return;
    }

    const result = await chrome.storage.local.get('models');
    let currentModels = result.models || [];
    currentModels = removeDuplicateModels(currentModels);

    const isLocal = isLocalEndpoint(serverEndpoint);
    let finalEncryptedKey = '';

    if (modelId && editingModelId === modelId) {
        // Editing existing model
        const modelIndex = currentModels.findIndex(m => m.id === modelId);
        if (modelIndex === -1) {
            showFormAlert('Model not found for updating.', 'error');
            return;
        }

        const originalModel = currentModels[modelIndex];
        if (apiKey) {
            finalEncryptedKey = await localCryptoUtils.encryptApiKey(apiKey);
        } else if (isLocal) {
            finalEncryptedKey = originalModel.apiKey || await localCryptoUtils.encryptApiKey('not-needed');
        } else {
            finalEncryptedKey = originalModel.apiKey;
        }

        const updatedModel = {
            id: modelId,
            label: label,
            modelRequestName: modelRequestName,
            serverEndpoint: serverEndpoint,
            contextSize: contextSize,
            maxCompletionTokens: maxCompletionTokens,
            promptTokenCost: promptTokenCost,
            completionTokenCost: completionTokenCost,
            temperature: temperature,
            topP: topP,
            topK: topK,
            apiKey: finalEncryptedKey,
            systemPrompt: systemPrompt,
            visionSupport: formData.get('visionSupport') === 'on',
            thinkSupport: formData.get('thinkSupport') === 'on',
            webSearchSupport: formData.get('webSearchSupport') === 'on',
            webScrapingSupport: formData.get('webScrapingSupport') === 'on',
            webSearchPrice: formData.get('webSearchPrice') !== null && formData.get('webSearchPrice') !== '' ? parseFloat(formData.get('webSearchPrice')) : 10,
            webScrapingPrice: formData.get('webScrapingPrice') !== null && formData.get('webScrapingPrice') !== '' ? parseFloat(formData.get('webScrapingPrice')) : 10,
            isDefault: formData.get('isDefault') === 'on'
        };

        if (updatedModel.isDefault) {
            currentModels = currentModels.map(m => ({ ...m, isDefault: false }));
        }
        currentModels[modelIndex] = updatedModel;
    } else {
        // Adding new model
        if (apiKey) {
            finalEncryptedKey = await localCryptoUtils.encryptApiKey(apiKey);
        } else if (isLocal) {
            finalEncryptedKey = await localCryptoUtils.encryptApiKey('not-needed');
        } else {
            showFormAlert('API Key is required for cloud models.', 'error');
            return;
        }

        const newModel = {
            id: generateId(),
            label: label,
            modelRequestName: modelRequestName,
            serverEndpoint: serverEndpoint,
            contextSize: contextSize,
            maxCompletionTokens: maxCompletionTokens,
            promptTokenCost: promptTokenCost,
            completionTokenCost: completionTokenCost,
            temperature: temperature,
            topP: topP,
            topK: topK,
            apiKey: finalEncryptedKey,
            systemPrompt: systemPrompt,
            visionSupport: formData.get('visionSupport') === 'on',
            thinkSupport: formData.get('thinkSupport') === 'on',
            webSearchSupport: formData.get('webSearchSupport') === 'on',
            webScrapingSupport: formData.get('webScrapingSupport') === 'on',
            webSearchPrice: formData.get('webSearchPrice') !== null && formData.get('webSearchPrice') !== '' ? parseFloat(formData.get('webSearchPrice')) : 10,
            webScrapingPrice: formData.get('webScrapingPrice') !== null && formData.get('webScrapingPrice') !== '' ? parseFloat(formData.get('webScrapingPrice')) : 10,
            isDefault: formData.get('isDefault') === 'on'
        };

        if (newModel.isDefault) {
            currentModels = currentModels.map(m => ({ ...m, isDefault: false }));
        }
        currentModels.push(newModel);
    }

    const hasDefault = currentModels.some(m => m.isDefault);
    if (!hasDefault && currentModels.length > 0) {
        currentModels[0].isDefault = true;
    }

    models = currentModels;
    await chrome.storage.local.set({ models: currentModels });

    editingModelId = null;

    loadModels();
    const modelFormContainer = document.getElementById('add-edit-model-form-container');
    modelFormContainer.classList.add('hidden');
    modelForm.reset();

    const successMessage = document.createElement('div');
    successMessage.textContent = modelId ? 'Model updated successfully!' : 'New model added successfully!';
    successMessage.classList.add('success-message');
    const modelsListDiv = document.getElementById('models-list');
    modelsListDiv.parentNode.insertBefore(successMessage, modelsListDiv);

    setTimeout(() => {
        successMessage.remove();
    }, 3000);
}

// Auto-resize textarea function
function autoResizeTextarea(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    const style = window.getComputedStyle(textarea);
    const borderTotal = style.boxSizing === 'border-box' ? ((parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0)) : 0;
    textarea.style.height = (textarea.scrollHeight + borderTotal) + 'px';
}

// Initialize modern interactions for the model form
function setupModelFormInteractions() {
    const modelForm = document.getElementById('model-form');
    if (!modelForm) return;

    // 1. Provider Presets Click Handlers
    const presetChips = document.querySelectorAll('.preset-chip');
    presetChips.forEach(chip => {
        chip.addEventListener('click', () => {
            presetChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');

            const providerKey = chip.dataset.provider;
            const preset = PROVIDER_PRESETS[providerKey];
            if (!preset) return;

            if (preset.endpoint) modelForm.elements['serverEndpoint'].value = preset.endpoint;
            if (preset.modelRequestName && modelForm.elements['modelRequestName']) {
                modelForm.elements['modelRequestName'].value = preset.modelRequestName;
            }
            if (providerKey === 'lm-studio') {
                detectActiveLMStudioPort().then(detectedPort => {
                    if (chip.classList.contains('active')) {
                        modelForm.elements['serverEndpoint'].value = `http://localhost:${detectedPort}/v1/chat/completions`;
                        updateApiKeyRequirements(modelForm.elements['serverEndpoint'].value);
                    }
                }).catch(() => {});
            }
            if (preset.label && (!modelForm.elements['label'].value || presetChips.length > 0)) {
                modelForm.elements['label'].value = preset.label;
            }
            if (preset.contextSize !== undefined) modelForm.elements['contextSize'].value = preset.contextSize;
            if (preset.maxCompletionTokens !== undefined) modelForm.elements['maxCompletionTokens'].value = preset.maxCompletionTokens;
            if (preset.promptTokenCost !== undefined) modelForm.elements['promptTokenCost'].value = preset.promptTokenCost;
            if (preset.completionTokenCost !== undefined) modelForm.elements['completionTokenCost'].value = preset.completionTokenCost;
            if (preset.thinkSupport !== undefined) modelForm.elements['thinkSupport'].checked = preset.thinkSupport;
            if (preset.visionSupport !== undefined) modelForm.elements['visionSupport'].checked = preset.visionSupport;
            if (preset.webSearchSupport !== undefined) {
                modelForm.elements['webSearchSupport'].checked = preset.webSearchSupport;
            } else if (isLocalEndpoint(preset.endpoint || '')) {
                modelForm.elements['webSearchSupport'].checked = false;
            }
            if (preset.webScrapingSupport !== undefined) {
                modelForm.elements['webScrapingSupport'].checked = preset.webScrapingSupport;
            } else if (isLocalEndpoint(preset.endpoint || '')) {
                modelForm.elements['webScrapingSupport'].checked = false;
            }

            updateApiKeyRequirements(modelForm.elements['serverEndpoint'].value);
            clearFormAlert();
        });
    });

    // 2. Server Endpoint live change listener
    const endpointInput = document.getElementById('server-endpoint');
    if (endpointInput) {
        endpointInput.addEventListener('input', () => {
            updateApiKeyRequirements(endpointInput.value);
        });
    }

    // 3. API Key Show/Hide Toggle
    const toggleKeyBtn = document.getElementById('toggle-api-key-btn');
    const apiKeyInput = document.getElementById('api-key');
    const showIcon = document.getElementById('eye-icon-show');
    const hideIcon = document.getElementById('eye-icon-hide');

    if (toggleKeyBtn && apiKeyInput) {
        toggleKeyBtn.addEventListener('click', () => {
            const isPassword = apiKeyInput.type === 'password';
            apiKeyInput.type = isPassword ? 'text' : 'password';
            if (showIcon && hideIcon) {
                showIcon.style.display = isPassword ? 'none' : 'block';
                hideIcon.style.display = isPassword ? 'block' : 'none';
            }
        });
    }

    // 4. Quick chips for Context Size and Max Tokens
    document.querySelectorAll('.chip-mini[data-context]').forEach(chip => {
        chip.addEventListener('click', () => {
            const input = document.getElementById('context-size');
            if (input) input.value = chip.dataset.context;
        });
    });

    document.querySelectorAll('.chip-mini[data-max-tokens]').forEach(chip => {
        chip.addEventListener('click', () => {
            const input = document.getElementById('max-completion-tokens');
            if (input) input.value = chip.dataset.maxTokens;
        });
    });

    // 5. Fetch Models from Server (/v1/models)
    const fetchBtn = document.getElementById('fetch-models-btn');
    const datalist = document.getElementById('models-datalist');

    if (fetchBtn) {
        fetchBtn.addEventListener('click', async () => {
            const endpoint = endpointInput ? endpointInput.value.trim() : '';
            if (!endpoint) {
                showFormAlert('Please enter a Server Endpoint first before fetching models.', 'error');
                return;
            }

            const apiKey = apiKeyInput ? apiKeyInput.value.trim() : '';
            const isLocal = isLocalEndpoint(endpoint);
            const modelsUrl = normalizeModelsEndpoint(endpoint);

            const originalBtnText = fetchBtn.innerHTML;
            fetchBtn.disabled = true;
            fetchBtn.innerHTML = 'Fetching...';
            clearFormAlert();

            try {
                let modelIds = [];
                let fetchError = null;
                let switchedPortDetected = null;

                // 1. Try background worker first (privileged, bypasses web-page CORS)
                try {
                    const bgResponse = await chrome.runtime.sendMessage({
                        type: 'FETCH_MODELS_FROM_ENDPOINT',
                        payload: { endpoint: modelsUrl, apiKey }
                    });
                    if (bgResponse && bgResponse.success && Array.isArray(bgResponse.models)) {
                        modelIds = bgResponse.models;
                        if (bgResponse.switchedPort && bgResponse.newEndpoint) {
                            switchedPortDetected = bgResponse.switchedPort;
                            if (endpointInput) endpointInput.value = bgResponse.newEndpoint;
                        }
                    } else if (bgResponse && bgResponse.error) {
                        fetchError = bgResponse.error;
                    }
                } catch (bgErr) {
                    console.warn('Background worker fetch unavailable, attempting direct fetch:', bgErr);
                }

                // 2. Fallback to direct fetch if background worker didn't provide models and didn't fail with server error
                if (modelIds.length === 0 && !fetchError) {
                    const headers = { 'Accept': 'application/json' };
                    if (apiKey && apiKey !== 'not-needed') {
                        headers['Authorization'] = `Bearer ${apiKey}`;
                    }

                    async function fetchUrlDirect(targetUrl) {
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 8000);
                        try {
                            const response = await fetch(targetUrl, {
                                method: 'GET',
                                headers: headers,
                                signal: controller.signal
                            });
                            clearTimeout(timeoutId);

                            if (!response.ok) {
                                throw new Error(`Server returned HTTP ${response.status}: ${response.statusText}`);
                            }

                            const data = await response.json();
                            let ids = [];
                            if (Array.isArray(data.data)) {
                                ids = data.data.map(m => m.id || m.name).filter(Boolean);
                            } else if (Array.isArray(data.models)) {
                                ids = data.models.map(m => m.name || m.id || m.model).filter(Boolean);
                            } else if (Array.isArray(data)) {
                                ids = data.map(m => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
                            }
                            return ids;
                        } catch (err) {
                            clearTimeout(timeoutId);
                            throw err;
                        }
                    }

                    try {
                        modelIds = await fetchUrlDirect(modelsUrl);
                    } catch (dirErr) {
                        const counterpart = getCounterpartLocalPortUrl(modelsUrl);
                        if (counterpart) {
                            try {
                                modelIds = await fetchUrlDirect(counterpart.altUrl);
                                switchedPortDetected = counterpart.altPort;
                                if (endpointInput) {
                                    endpointInput.value = endpoint.replace(`:${counterpart.origPort}`, `:${counterpart.altPort}`);
                                }
                            } catch (_) {
                                throw dirErr;
                            }
                        } else {
                            throw dirErr;
                        }
                    }
                } else if (modelIds.length === 0 && fetchError) {
                    throw new Error(fetchError);
                }

                if (modelIds.length === 0) {
                    showFormAlert('Connected to server, but no models were found in the response.', 'error');
                    return;
                }

                // Populate datalist
                if (datalist) {
                    datalist.innerHTML = '';
                    modelIds.forEach(id => {
                        const opt = document.createElement('option');
                        opt.value = id;
                        datalist.appendChild(opt);
                    });
                }

                // Auto-fill Model Request Name if empty or currently placeholder
                const modelReqInput = document.getElementById('model-request-name');
                if (modelReqInput && (!modelReqInput.value || modelReqInput.value.includes('qwen2.5-7b') || modelReqInput.value.trim() === '')) {
                    modelReqInput.value = modelIds[0];
                }

                let successMsg = `Successfully loaded <strong>${modelIds.length}</strong> models from server! You can now choose from the dropdown list.`;
                if (switchedPortDetected) {
                    successMsg = `Detected active LM Studio / Bionic server on port <strong>${switchedPortDetected}</strong>! Automatically updated endpoint and loaded <strong>${modelIds.length}</strong> models.`;
                }
                showFormAlert(successMsg, 'success');

            } catch (err) {
                console.error('Error fetching models:', err);
                let friendlyMsg = err.message;
                if (err.name === 'AbortError') {
                    friendlyMsg = 'Request timed out. Please check if the server is running.';
                } else if (friendlyMsg.includes('Failed to fetch') && isLocal) {
                    friendlyMsg = `Could not connect to local server (${modelsUrl}). In LM Studio / Bionic, check if your server port is 1234 or 1235 and make sure the <strong>CORS</strong> toggle is turned <strong>ON</strong>.`;
                }
                showFormAlert(`Failed to fetch models: ${friendlyMsg}`, 'error');
            } finally {
                fetchBtn.disabled = false;
                fetchBtn.innerHTML = originalBtnText;
            }
        });
    }

    // 6. Test Connection Button
    const testBtn = document.getElementById('test-connection-btn');
    const testBadge = document.getElementById('test-status-badge');

    if (testBtn) {
        testBtn.addEventListener('click', async () => {
            const endpoint = endpointInput ? endpointInput.value.trim() : '';
            const modelReqInput = document.getElementById('model-request-name');
            const modelName = modelReqInput ? modelReqInput.value.trim() : '';
            let apiKey = apiKeyInput ? apiKeyInput.value.trim() : '';
            const isLocal = isLocalEndpoint(endpoint);
            const chatUrl = normalizeChatEndpoint(endpoint);

            if (!endpoint) {
                showFormAlert('Please enter a Server Endpoint to test.', 'error');
                return;
            }
            if (!modelName) {
                showFormAlert('Please enter a Model Request Name to test.', 'error');
                return;
            }

            // If editing and apiKey input is empty, try to decrypt current key
            if (!apiKey && editingModelId) {
                try {
                    const { getCryptoUtils } = await import('./crypto-manager-options.js');
                    const localCryptoUtils = await getCryptoUtils();
                    const currentModel = models.find(m => m.id === editingModelId);
                    if (localCryptoUtils && currentModel && currentModel.apiKey) {
                        apiKey = await localCryptoUtils.decryptApiKey(currentModel.apiKey);
                    }
                } catch (e) {
                    console.warn('Could not decrypt current key for test:', e);
                }
            }

            if (!isLocal && !apiKey) {
                showFormAlert('API Key is required to test cloud connection.', 'error');
                return;
            }

            if (testBadge) {
                testBadge.style.display = 'inline-flex';
                testBadge.className = 'test-status-badge loading';
                testBadge.textContent = 'Testing connection...';
            }
            testBtn.disabled = true;

            const startTime = Date.now();
            try {
                let testSuccess = false;
                let testLatency = 0;
                let testError = null;
                let switchedPortDetected = null;

                // 1. Try background worker first (privileged, bypasses web-page CORS)
                try {
                    const bgResponse = await chrome.runtime.sendMessage({
                        type: 'TEST_MODEL_ENDPOINT',
                        payload: { endpoint: chatUrl, modelName, apiKey }
                    });
                    if (bgResponse && bgResponse.success) {
                        testSuccess = true;
                        testLatency = bgResponse.latency || (Date.now() - startTime);
                        if (bgResponse.switchedPort && bgResponse.newEndpoint) {
                            if (endpointInput) endpointInput.value = bgResponse.newEndpoint;
                            switchedPortDetected = bgResponse.switchedPort;
                        }
                    } else if (bgResponse && bgResponse.error) {
                        testError = bgResponse.error;
                    }
                } catch (bgErr) {
                    console.warn('Background worker test unavailable, attempting direct fetch:', bgErr);
                }

                // 2. Fallback to direct fetch
                if (!testSuccess && !testError) {
                    const headers = { 'Content-Type': 'application/json' };
                    if (apiKey && apiKey !== 'not-needed') {
                        headers['Authorization'] = `Bearer ${apiKey}`;
                    }

                    async function executeDirectTest(targetUrl) {
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 12000);
                        try {
                            const response = await fetch(targetUrl, {
                                method: 'POST',
                                headers: headers,
                                body: JSON.stringify({
                                    model: modelName,
                                    messages: [{ role: 'user', content: 'Respond with the word OK' }],
                                    max_tokens: 5,
                                    stream: false
                                }),
                                signal: controller.signal
                            });
                            clearTimeout(timeoutId);

                            if (!response.ok) {
                                let errDetail = `HTTP ${response.status}`;
                                try {
                                    const errJson = await response.json();
                                    if (errJson?.error?.message) errDetail += `: ${errJson.error.message}`;
                                } catch (_) {}
                                return { success: false, error: errDetail };
                            }
                            return { success: true };
                        } catch (e) {
                            clearTimeout(timeoutId);
                            throw e;
                        }
                    }

                    try {
                        const directRes = await executeDirectTest(chatUrl);
                        testLatency = Date.now() - startTime;
                        if (directRes.success) {
                            testSuccess = true;
                        } else {
                            testError = directRes.error;
                        }
                    } catch (dirErr) {
                        const counterpart = getCounterpartLocalPortUrl(chatUrl);
                        if (counterpart) {
                            try {
                                const altRes = await executeDirectTest(counterpart.altUrl);
                                testLatency = Date.now() - startTime;
                                if (altRes.success) {
                                    testSuccess = true;
                                    switchedPortDetected = counterpart.altPort;
                                    if (endpointInput) {
                                        endpointInput.value = endpoint.replace(`:${counterpart.origPort}`, `:${counterpart.altPort}`);
                                    }
                                } else {
                                    testError = altRes.error;
                                }
                            } catch (_) {
                                throw dirErr;
                            }
                        } else {
                            throw dirErr;
                        }
                    }
                }

                if (testSuccess) {
                    if (testBadge) {
                        testBadge.className = 'test-status-badge success';
                        const portNote = switchedPortDetected ? ` (auto-detected port ${switchedPortDetected})` : '';
                        testBadge.textContent = `Connected successfully! (${testLatency}ms)${portNote}`;
                    }
                } else {
                    if (testBadge) {
                        testBadge.className = 'test-status-badge error';
                        testBadge.textContent = `Connection failed (${testError || 'Unknown error'})`;
                    }
                }
            } catch (err) {
                console.error('Test connection error:', err);
                let friendlyMsg = err.message;
                if (err.name === 'AbortError') friendlyMsg = 'Timeout (12s)';
                else if (friendlyMsg.includes('Failed to fetch') && isLocal) {
                    friendlyMsg = 'Cannot reach local server. In LM Studio / Bionic, check port (1234 or 1235) and make sure CORS toggle is ON in Local Model API settings.';
                }

                if (testBadge) {
                    testBadge.className = 'test-status-badge error';
                    testBadge.textContent = `Connection error: ${friendlyMsg}`;
                }
            } finally {
                testBtn.disabled = false;
            }
        });
    }
}

// Export functions
export { 
    loadModels, 
    handleEditModel, 
    handleDuplicateModel, 
    handleDeleteModel, 
    handleModelFormSubmission, 
    autoResizeTextarea, 
    setupModelFormInteractions, 
    updateApiKeyRequirements,
    models, 
    editingModelId, 
    generateId,
    PROVIDER_PRESETS,
    isLocalEndpoint
};
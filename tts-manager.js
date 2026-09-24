// TTS Model management functionality

let ttsModels = [];
let editingTtsModelId = null;

// Function to generate a unique ID (cryptographically secure)
function generateId() {
    const randomBytes = new Uint8Array(8);
    crypto.getRandomValues(randomBytes);
    return '_' + Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Function to remove duplicates
function removeDuplicateTtsModels(ttsModelsList) {
    const uniqueIds = new Set();
    const uniqueTtsModels = [];

    for (const model of ttsModelsList) {
        if (!uniqueIds.has(model.id)) {
            uniqueIds.add(model.id);
            uniqueTtsModels.push(model);
        } else {
            console.warn(`Duplicate TTS model found with ID: ${model.id}, Label: ${model.label}`);
        }
    }

    return uniqueTtsModels;
}

// Function to get default Smart Reader Pro models
function getDefaultSmartReaderModels() {
    return [
        {
            id: 'srp_auto',
            label: 'Smart Reader Pro - 🌐 Auto (ავტომატური ენა)',
            provider: 'smart-reader-pro',
            serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
            apiKey: '',
            defaultVoice: 'auto',
            model: 'edge-tts',
            responseFormat: 'mp3',
            speed: 1.0,
            price: 0,
            isDefault: true
        },
        {
            id: 'srp_eka_ka',
            label: 'Smart Reader Pro - 🇬🇪 ეკა (ქართული)',
            provider: 'smart-reader-pro',
            serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
            apiKey: '',
            defaultVoice: 'ka-GE-EkaNeural',
            model: 'edge-tts',
            responseFormat: 'mp3',
            speed: 1.0,
            price: 0,
            isDefault: false
        },
        {
            id: 'srp_giorgi_ka',
            label: 'Smart Reader Pro - 🇬🇪 გიორგი (ქართული)',
            provider: 'smart-reader-pro',
            serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
            apiKey: '',
            defaultVoice: 'ka-GE-GiorgiNeural',
            model: 'edge-tts',
            responseFormat: 'mp3',
            speed: 1.0,
            price: 0,
            isDefault: false
        },
        {
            id: 'srp_jenny_en',
            label: 'Smart Reader Pro - 🇺🇸 Jenny (English)',
            provider: 'smart-reader-pro',
            serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
            apiKey: '',
            defaultVoice: 'en-US-JennyNeural',
            model: 'edge-tts',
            responseFormat: 'mp3',
            speed: 1.0,
            price: 0,
            isDefault: false
        },
        {
            id: 'srp_svetlana_ru',
            label: 'Smart Reader Pro - 🇷🇺 Svetlana (Русский)',
            provider: 'smart-reader-pro',
            serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
            apiKey: '',
            defaultVoice: 'ru-RU-SvetlanaNeural',
            model: 'edge-tts',
            responseFormat: 'mp3',
            speed: 1.0,
            price: 0,
            isDefault: false
        }
    ];
}

// Function to toggle form fields based on provider
function toggleProviderFields(provider) {
    const isSrp = provider === 'smart-reader-pro';
    const endpointInput = document.getElementById('tts-server-endpoint');
    const apiKeyInput = document.getElementById('tts-api-key');
    const apiKeyStar = document.getElementById('tts-api-key-required-star');
    const apiKeyHelper = document.getElementById('tts-api-key-helper');
    const modelInput = document.getElementById('tts-model');
    const voiceInput = document.getElementById('tts-default-voice');
    const priceInput = document.getElementById('tts-price');
    const providerSelect = document.getElementById('tts-provider');

    if (providerSelect) providerSelect.value = provider;

    if (isSrp) {
        if (endpointInput && (!endpointInput.value || endpointInput.value.includes('api.venice.ai'))) {
            endpointInput.value = 'https://smart-reader-pro.vercel.app/api/tts';
        }
        if (apiKeyStar) apiKeyStar.style.display = 'none';
        if (apiKeyHelper) apiKeyHelper.style.display = 'block';
        if (apiKeyInput) {
            apiKeyInput.required = false;
            apiKeyInput.placeholder = 'არ არის საჭირო (უფასოა)';
        }
        if (modelInput && (!modelInput.value || modelInput.value === 'tts-kokoro')) {
            modelInput.value = 'edge-tts';
        }
        if (voiceInput && (!voiceInput.value || voiceInput.value === 'af_sky')) {
            voiceInput.value = 'auto';
        }
        if (priceInput && (!priceInput.value || priceInput.value === '3.50')) {
            priceInput.value = '0';
        }
    } else {
        if (endpointInput && endpointInput.value.includes('smart-reader-pro')) {
            endpointInput.value = 'https://api.venice.ai';
        }
        if (apiKeyStar) apiKeyStar.style.display = 'inline';
        if (apiKeyHelper) apiKeyHelper.style.display = 'none';
        if (apiKeyInput) {
            apiKeyInput.required = true;
            apiKeyInput.placeholder = '';
        }
        if (modelInput && modelInput.value === 'edge-tts') {
            modelInput.value = 'tts-kokoro';
        }
        if (voiceInput && (voiceInput.value === 'auto' || voiceInput.value === 'ka-GE-EkaNeural' || voiceInput.value === 'ka-GE-GiorgiNeural')) {
            voiceInput.value = 'af_sky';
        }
    }
}

// Function to add Smart Reader Pro presets
async function addSmartReaderProPresets() {
    try {
        const result = await chrome.storage.local.get('ttsModels');
        let currentModels = result.ttsModels || [];
        currentModels = removeDuplicateTtsModels(currentModels);

        const srpPresets = getDefaultSmartReaderModels();
        let addedCount = 0;

        for (const preset of srpPresets) {
            if (!currentModels.some(m => m.id === preset.id || m.label === preset.label)) {
                if (currentModels.length === 0 && preset.id === 'srp_auto') {
                    preset.isDefault = true;
                }
                currentModels.push(preset);
                addedCount++;
            }
        }

        await chrome.storage.local.set({ ttsModels: currentModels });
        await loadTtsModels();
        alert('✅ Smart Reader Pro ნეირონული ხმები (ავტომატური, ეკა, გიორგი, Jenny, Svetlana) წარმატებით დაემატა!');
    } catch (err) {
        console.error('Error adding Smart Reader Pro presets:', err);
        alert('დაფიქსირდა შეცდომა: ' + err.message);
    }
}

// Load and display TTS models
async function loadTtsModels() {
    try {
        const result = await chrome.storage.local.get('ttsModels');
        let ttsModelsList = result.ttsModels || [];

        // Auto-seed with Smart Reader Pro Georgian voices if list is empty
        if (ttsModelsList.length === 0) {
            ttsModelsList = getDefaultSmartReaderModels();
            await chrome.storage.local.set({ ttsModels: ttsModelsList });
        }

        // Remove duplicate models to ensure data integrity
        ttsModelsList = removeDuplicateTtsModels(ttsModelsList);

        // Save the cleaned list back to storage
        await chrome.storage.local.set({ ttsModels: ttsModelsList });

        ttsModels = ttsModelsList;
        const ttsModelsListDiv = document.getElementById('tts-models-list');
        ttsModelsListDiv.innerHTML = ''; // Clear current list

        ttsModels.forEach(model => {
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
            editBtn.classList.add('edit-tts-model-btn');
            editBtn.addEventListener('click', () => handleEditTtsModel(model));

            const duplicateBtn = document.createElement('button');
            duplicateBtn.textContent = 'Duplicate';
            duplicateBtn.classList.add('duplicate-tts-model-btn');
            duplicateBtn.addEventListener('click', () => handleDuplicateTtsModel(model.id));

            const deleteBtn = document.createElement('button');
            deleteBtn.textContent = 'Delete';
            deleteBtn.classList.add('delete-tts-model-btn');
            deleteBtn.addEventListener('click', () => handleDeleteTtsModel(model.id));

            actionsDiv.appendChild(editBtn);
            actionsDiv.appendChild(duplicateBtn);
            actionsDiv.appendChild(deleteBtn);
            modelItem.appendChild(dragHandle);
            modelItem.appendChild(labelSpan);
            modelItem.appendChild(actionsDiv);
            ttsModelsListDiv.appendChild(modelItem);
        });
    } catch (error) {
        console.error('Error loading TTS models:', error);
        const ttsModelsListDiv = document.getElementById('tts-models-list');
        ttsModelsListDiv.innerHTML = '<p>Error loading TTS models. Please refresh the page.</p>';
    }
}

// Handle Edit TTS Model
async function handleEditTtsModel(model) {
    try {
        const isSrp = model.provider === 'smart-reader-pro' || !model.apiKey || (model.serverEndpoint && model.serverEndpoint.includes('smart-reader-pro'));
        let decryptedApiKey = '';

        if (!isSrp && model.apiKey) {
            const { getCryptoUtils } = await import('./crypto-manager-options.js');
            const localCryptoUtils = await getCryptoUtils();
            if (!localCryptoUtils) {
                alert('Master password is required to edit an encrypted TTS model.');
                return;
            }
            try {
                decryptedApiKey = await localCryptoUtils.decryptApiKey(model.apiKey);
            } catch (decryptionError) {
                console.warn(`Could not decrypt API key for TTS model "${model.label}". It is likely corrupted. Please re-enter and save.`);
            }
        }

        const ttsModelFormSection = document.getElementById('add-edit-tts-model-form-container');
        ttsModelFormSection.classList.remove('hidden');
        ttsModelFormSection.scrollIntoView({ behavior: 'smooth' });
        const formTitle = document.getElementById('tts-form-title');
        formTitle.textContent = 'Edit TTS Model';

        editingTtsModelId = model.id;

        const provider = model.provider || (isSrp ? 'smart-reader-pro' : 'openai');
        toggleProviderFields(provider);

        const ttsModelForm = document.getElementById('tts-model-form');
        ttsModelForm.elements['tts-model-id'].value = model.id;
        if (ttsModelForm.elements['tts-provider']) {
            ttsModelForm.elements['tts-provider'].value = provider;
        }
        ttsModelForm.elements['tts-label'].value = model.label;
        ttsModelForm.elements['tts-serverEndpoint'].value = model.serverEndpoint;
        ttsModelForm.elements['tts-apiKey'].value = decryptedApiKey;
        ttsModelForm.elements['tts-defaultVoice'].value = model.defaultVoice || (isSrp ? 'ka-GE-EkaNeural' : 'af_sky');
        ttsModelForm.elements['tts-model'].value = model.model || (isSrp ? 'edge-tts' : 'tts-kokoro');
        ttsModelForm.elements['tts-responseFormat'].value = model.responseFormat || 'mp3';
        ttsModelForm.elements['tts-speed'].value = model.speed || 1.0;
        ttsModelForm.elements['tts-price'].value = model.price !== undefined ? model.price : (isSrp ? '0' : '');
        ttsModelForm.elements['tts-isDefault'].checked = model.isDefault;
    } catch (error) {
        console.error('Error in handleEditTtsModel:', error);
        alert('An error occurred while trying to edit the TTS model. Please check the console for details.');
    }
}

// Handle Duplicate TTS Model
async function handleDuplicateTtsModel(modelIdToDuplicate) {
    const result = await chrome.storage.local.get('ttsModels');
    let ttsModelsList = result.ttsModels || [];

    ttsModelsList = removeDuplicateTtsModels(ttsModelsList);

    const modelToDuplicate = ttsModelsList.find(model => model.id === modelIdToDuplicate);

    if (modelToDuplicate) {
        const duplicatedModel = {
            id: generateId(),
            label: `${modelToDuplicate.label} (Copy)`,
            serverEndpoint: modelToDuplicate.serverEndpoint,
            apiKey: modelToDuplicate.apiKey,
            defaultVoice: modelToDuplicate.defaultVoice,
            model: modelToDuplicate.model,
            responseFormat: modelToDuplicate.responseFormat,
            speed: modelToDuplicate.speed,
            price: modelToDuplicate.price,
            isDefault: false
        };

        const originalIndex = ttsModelsList.findIndex(model => model.id === modelIdToDuplicate);
        if (originalIndex !== -1) {
            ttsModelsList.splice(originalIndex + 1, 0, duplicatedModel);
        } else {
            ttsModelsList.push(duplicatedModel);
        }

        await chrome.storage.local.set({ ttsModels: ttsModelsList });
        loadTtsModels();
    }
}

// Handle Delete TTS Model
async function handleDeleteTtsModel(modelIdToDelete) {
    if (!confirm('Are you sure you want to delete this TTS model?')) {
        return;
    }
    const result = await chrome.storage.local.get('ttsModels');
    let ttsModelsList = result.ttsModels || [];

    ttsModelsList = removeDuplicateTtsModels(ttsModelsList);

    const modelToDelete = ttsModelsList.find(m => m.id === modelIdToDelete);

    const updatedModels = ttsModelsList.filter(model => model.id !== modelIdToDelete);

    if (modelToDelete && modelToDelete.isDefault && updatedModels.length > 0) {
        updatedModels[0].isDefault = true;
    }

    await chrome.storage.local.set({ ttsModels: updatedModels });
    loadTtsModels();
}

// Input validation for TTS models
function validateTtsModelInput(label, serverEndpoint, apiKey, defaultVoice, model, responseFormat, speed, price, provider = 'openai') {
    const errors = [];

    if (!label || label.trim().length === 0) {
        errors.push('TTS model label is required.');
    }

    if (!serverEndpoint || serverEndpoint.trim().length === 0) {
        errors.push('Server endpoint is required.');
    } else {
        try {
            new URL(serverEndpoint);
        } catch {
            errors.push('Server endpoint must be a valid URL.');
        }
    }

    if (provider !== 'smart-reader-pro' && (!apiKey || apiKey.trim().length === 0)) {
        errors.push('API key is required for OpenAI-compatible models.');
    }

    if (speed && (isNaN(speed) || speed < 0.25 || speed > 4.0)) {
        errors.push('Speed must be between 0.25 and 4.0.');
    }

    if (price && (isNaN(price) || price < 0)) {
        errors.push('Price must be a non-negative number.');
    }

    return errors;
}

// Sanitize input
function sanitizeInput(input) {
    if (typeof input !== 'string') return input;
    return input.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/on\w+\s*=/gi, '');
}

// Handle TTS form submission
async function handleTtsModelFormSubmission(event) {
    event.preventDefault();
    const ttsModelForm = document.getElementById('tts-model-form');
    const formData = new FormData(ttsModelForm);
    const modelId = formData.get('tts-model-id');
    const provider = formData.get('tts-provider') || 'smart-reader-pro';
    const isSrp = provider === 'smart-reader-pro';

    const label = sanitizeInput(formData.get('tts-label'));
    const serverEndpoint = sanitizeInput(formData.get('tts-serverEndpoint'));
    const apiKey = sanitizeInput(formData.get('tts-apiKey'));
    const defaultVoice = sanitizeInput(formData.get('tts-defaultVoice'));
    const model = sanitizeInput(formData.get('tts-model'));
    const responseFormat = sanitizeInput(formData.get('tts-responseFormat'));
    const speed = parseFloat(formData.get('tts-speed')) || 1.0;
    const price = formData.get('tts-price') ? parseFloat(formData.get('tts-price')) : (isSrp ? 0 : null);

    const validationErrors = validateTtsModelInput(label, serverEndpoint, apiKey, defaultVoice, model, responseFormat, speed, price, provider);
    if (validationErrors.length > 0) {
        alert('Validation errors:\n' + validationErrors.join('\n'));
        return;
    }

    let localCryptoUtils = null;
    if (!isSrp) {
        const { getCryptoUtils } = await import('./crypto-manager-options.js');
        localCryptoUtils = await getCryptoUtils();
        if (!localCryptoUtils) {
            alert('Master password is required to save an OpenAI-compatible TTS model.');
            return;
        }
    }

    const result = await chrome.storage.local.get('ttsModels');
    let currentModels = result.ttsModels || [];
    currentModels = removeDuplicateTtsModels(currentModels);

    if (modelId && editingTtsModelId === modelId) {
        // Editing
        const modelIndex = currentModels.findIndex(m => m.id === modelId);
        if (modelIndex !== -1) {
            const apiKeyValue = formData.get('tts-apiKey');
            let encryptedApiKey = currentModels[modelIndex].apiKey || '';
            if (!isSrp && apiKeyValue && localCryptoUtils) {
                encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKeyValue);
            } else if (isSrp) {
                encryptedApiKey = '';
            }

            const updatedModel = {
                id: modelId,
                label,
                provider,
                serverEndpoint,
                apiKey: encryptedApiKey,
                defaultVoice,
                model,
                responseFormat,
                speed,
                price: isSrp ? 0 : price,
                isDefault: formData.get('tts-isDefault') === 'on'
            };

            if (updatedModel.isDefault) {
                currentModels = currentModels.map(m => ({ ...m, isDefault: false }));
            }
            currentModels[modelIndex] = updatedModel;
        }
    } else {
        // Adding new
        let encryptedApiKey = '';
        if (!isSrp) {
            const apiKeyValue = formData.get('tts-apiKey');
            if (!apiKeyValue) {
                alert('API Key is required for new OpenAI-compatible TTS models.');
                return;
            }
            encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKeyValue);
        }

        const newModel = {
            id: generateId(),
            label,
            provider,
            serverEndpoint,
            apiKey: encryptedApiKey,
            defaultVoice,
            model,
            responseFormat,
            speed,
            price: isSrp ? 0 : price,
            isDefault: formData.get('tts-isDefault') === 'on'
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

    ttsModels = currentModels;
    await chrome.storage.local.set({ ttsModels: currentModels });

    editingTtsModelId = null;

    await loadTtsModels();
    const ttsModelFormSection = document.getElementById('add-edit-tts-model-form-container');
    ttsModelFormSection.classList.add('hidden');
    ttsModelForm.reset();

    const successMessage = document.createElement('div');
    successMessage.textContent = modelId ? 'TTS model updated successfully!' : 'New TTS model added successfully!';
    successMessage.classList.add('success-message');
    const ttsModelsListDiv = document.getElementById('tts-models-list');
    ttsModelsListDiv.parentNode.insertBefore(successMessage, ttsModelsListDiv);

    setTimeout(() => {
        successMessage.remove();
    }, 3000);
}

// Export functions
export {
    loadTtsModels,
    handleEditTtsModel,
    handleDuplicateTtsModel,
    handleDeleteTtsModel,
    handleTtsModelFormSubmission,
    getDefaultSmartReaderModels,
    toggleProviderFields,
    addSmartReaderProPresets,
    ttsModels,
    editingTtsModelId
};
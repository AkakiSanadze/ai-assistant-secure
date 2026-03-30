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

// Load and display TTS models
async function loadTtsModels() {
    try {
        const result = await chrome.storage.local.get('ttsModels');
        let ttsModelsList = result.ttsModels || [];

        // Remove duplicate models to ensure data integrity
        ttsModelsList = removeDuplicateTtsModels(ttsModelsList);

        // Save the cleaned list back to storage
        await chrome.storage.local.set({ ttsModels: ttsModelsList });

        ttsModels = ttsModelsList;
        const ttsModelsListDiv = document.getElementById('tts-models-list');
        ttsModelsListDiv.innerHTML = ''; // Clear current list

        if (ttsModels.length === 0) {
            ttsModelsListDiv.innerHTML = '<p>No TTS models configured yet.</p>';
            return;
        }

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
        const { getCryptoUtils } = await import('./crypto-manager-options.js');
        const localCryptoUtils = await getCryptoUtils();
        if (!localCryptoUtils) {
            alert('Master password is required to edit a TTS model.');
            return;
        }

        const ttsModelFormSection = document.getElementById('add-edit-tts-model-form-container');
        ttsModelFormSection.classList.remove('hidden');
        ttsModelFormSection.scrollIntoView({ behavior: 'smooth' });
        const formTitle = document.getElementById('tts-form-title');
        formTitle.textContent = 'Edit TTS Model';

        editingTtsModelId = model.id;

        let decryptedApiKey = '';
        if (model.apiKey) {
            try {
                decryptedApiKey = await localCryptoUtils.decryptApiKey(model.apiKey);
            } catch (decryptionError) {
                console.warn(`Could not decrypt API key for TTS model "${model.label}". It is likely corrupted. Please re-enter and save.`);
            }
        }

        const ttsModelForm = document.getElementById('tts-model-form');
        ttsModelForm.elements['tts-model-id'].value = model.id;
        ttsModelForm.elements['tts-label'].value = model.label;
        ttsModelForm.elements['tts-serverEndpoint'].value = model.serverEndpoint;
        ttsModelForm.elements['tts-apiKey'].value = decryptedApiKey;
        ttsModelForm.elements['tts-defaultVoice'].value = model.defaultVoice || 'af_sky';
        ttsModelForm.elements['tts-model'].value = model.model || 'tts-kokoro';
        ttsModelForm.elements['tts-responseFormat'].value = model.responseFormat || 'mp3';
        ttsModelForm.elements['tts-speed'].value = model.speed || 1.0;
        ttsModelForm.elements['tts-price'].value = model.price !== undefined ? model.price : '';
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
function validateTtsModelInput(label, serverEndpoint, apiKey, defaultVoice, model, responseFormat, speed, price) {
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

    if (!apiKey || apiKey.trim().length === 0) {
        errors.push('API key is required.');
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

    const label = sanitizeInput(formData.get('tts-label'));
    const serverEndpoint = sanitizeInput(formData.get('tts-serverEndpoint'));
    const apiKey = sanitizeInput(formData.get('tts-apiKey'));
    const defaultVoice = sanitizeInput(formData.get('tts-defaultVoice'));
    const model = sanitizeInput(formData.get('tts-model'));
    const responseFormat = sanitizeInput(formData.get('tts-responseFormat'));
    const speed = parseFloat(formData.get('tts-speed'));
    const price = formData.get('tts-price') ? parseFloat(formData.get('tts-price')) : null;

    const validationErrors = validateTtsModelInput(label, serverEndpoint, apiKey, defaultVoice, model, responseFormat, speed, price);
    if (validationErrors.length > 0) {
        alert('Validation errors:\n' + validationErrors.join('\n'));
        return;
    }

    const { getCryptoUtils } = await import('./crypto-manager-options.js');
    const localCryptoUtils = await getCryptoUtils();
    if (!localCryptoUtils) {
        alert('Master password is required to save a TTS model.');
        return;
    }

    const result = await chrome.storage.local.get('ttsModels');
    let currentModels = result.ttsModels || [];
    currentModels = removeDuplicateTtsModels(currentModels);

    if (modelId && editingTtsModelId === modelId) {
        // Editing
        const modelIndex = currentModels.findIndex(m => m.id === modelId);
        if (modelIndex !== -1) {
            const apiKeyValue = formData.get('tts-apiKey');
            let encryptedApiKey = currentModels[modelIndex].apiKey;
            if (apiKeyValue) {
                encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKeyValue);
            }

            const updatedModel = {
                id: modelId,
                label,
                serverEndpoint,
                apiKey: encryptedApiKey,
                defaultVoice,
                model,
                responseFormat,
                speed,
                price,
                isDefault: formData.get('tts-isDefault') === 'on'
            };

            if (updatedModel.isDefault) {
                currentModels = currentModels.map(m => ({ ...m, isDefault: false }));
            }
            currentModels[modelIndex] = updatedModel;
        }
    } else {
        // Adding new
        const apiKeyValue = formData.get('tts-apiKey');
        if (!apiKeyValue) {
            alert('API Key is required for new TTS models.');
            return;
        }
        const encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKeyValue);

        const newModel = {
            id: generateId(),
            label,
            serverEndpoint,
            apiKey: encryptedApiKey,
            defaultVoice,
            model,
            responseFormat,
            speed,
            price,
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

    loadTtsModels();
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
export { loadTtsModels, handleEditTtsModel, handleDuplicateTtsModel, handleDeleteTtsModel, handleTtsModelFormSubmission, ttsModels, editingTtsModelId };
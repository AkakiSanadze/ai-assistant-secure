// Model management functionality

let models = [];
let editingModelId = null;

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

// Load and display models
async function loadModels() {
    try {
        const result = await chrome.storage.local.get('models');
        let modelsList = result.models || [];

        // Remove duplicate models to ensure data integrity
        modelsList = removeDuplicateModels(modelsList);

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

        let decryptedApiKey = '';
        if (model.apiKey) {
            try {
                decryptedApiKey = await localCryptoUtils.decryptApiKey(model.apiKey);
            } catch (decryptionError) {
                console.warn(`Could not decrypt API key for model "${model.label}". It is likely corrupted. Please re-enter and save.`);
                // API key field will be left blank.
            }
        }

        const modelForm = document.getElementById('model-form');
        modelForm.elements['model-id'].value = model.id;
        modelForm.elements['label'].value = model.label;
        modelForm.elements['modelRequestName'].value = model.modelRequestName;
        modelForm.elements['serverEndpoint'].value = model.serverEndpoint;
        modelForm.elements['contextSize'].value = model.contextSize || '';
        modelForm.elements['promptTokenCost'].value = model.promptTokenCost || '';
        modelForm.elements['completionTokenCost'].value = model.completionTokenCost || '';
        modelForm.elements['temperature'].value = model.temperature !== undefined ? model.temperature : '';
        modelForm.elements['topP'].value = model.topP !== undefined ? model.topP : '';
        modelForm.elements['topK'].value = model.topK !== undefined ? model.topK : '';
        modelForm.elements['apiKey'].value = decryptedApiKey;
        modelForm.elements['systemPrompt'].value = model.systemPrompt || '';
        autoResizeTextarea(document.getElementById('system-prompt'));
        modelForm.elements['visionSupport'].checked = model.visionSupport;
        modelForm.elements['thinkSupport'].checked = model.thinkSupport;
        modelForm.elements['webSearchSupport'].checked = model.webSearchSupport;
        modelForm.elements['webScrapingSupport'].checked = model.webScrapingSupport;
        modelForm.elements['webSearchPrice'].value = model.webSearchPrice !== undefined && model.webSearchPrice !== null ? model.webSearchPrice : 10;
        modelForm.elements['webScrapingPrice'].value = model.webScrapingPrice !== undefined && model.webScrapingPrice !== null ? model.webScrapingPrice : 10;
        modelForm.elements['isDefault'].checked = model.isDefault;
        autoResizeTextarea(document.getElementById('system-prompt'));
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
function validateModelInput(label, modelRequestName, serverEndpoint, apiKey, systemPrompt, contextSize, promptTokenCost, completionTokenCost, temperature, topP, topK) {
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

    // API key validation
    if (!apiKey || apiKey.trim().length === 0) {
        errors.push('API key is required.');
    } else if (apiKey.length > 1000) {
        errors.push('API key must be less than 1000 characters.');
    }

    // System prompt validation
    // Limit removed as per user request
    /*
    if (systemPrompt && systemPrompt.length > 10000) {
        errors.push('System prompt must be less than 10000 characters.');
    }
    */

    // Context size validation
    if (contextSize && (isNaN(contextSize) || contextSize < 1)) {
        errors.push('Context size must be a number greater than 0.');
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
    const modelForm = document.getElementById('model-form');
    const formData = new FormData(modelForm);
    const modelId = formData.get('model-id');

    // Sanitize inputs
    const label = sanitizeInput(formData.get('label'));
    const modelRequestName = sanitizeInput(formData.get('modelRequestName'));
    const serverEndpoint = sanitizeInput(formData.get('serverEndpoint'));
    const apiKey = sanitizeInput(formData.get('apiKey'));
    const systemPrompt = sanitizeInput(formData.get('systemPrompt'));
    const contextSize = formData.get('contextSize') ? parseInt(formData.get('contextSize'), 10) : null;
    const promptTokenCost = formData.get('promptTokenCost') ? parseFloat(formData.get('promptTokenCost')) : null;
    const completionTokenCost = formData.get('completionTokenCost') ? parseFloat(formData.get('completionTokenCost')) : null;
    const temperature = formData.get('temperature') ? parseFloat(formData.get('temperature')) : undefined;
    const topP = formData.get('topP') ? parseFloat(formData.get('topP')) : undefined;
    const topK = formData.get('topK') ? parseInt(formData.get('topK'), 10) : undefined;

    // Validate inputs
    const validationErrors = validateModelInput(label, modelRequestName, serverEndpoint, apiKey, systemPrompt, contextSize, promptTokenCost, completionTokenCost, temperature, topP, topK);
    if (validationErrors.length > 0) {
        alert('Validation errors:\n' + validationErrors.join('\n'));
        return;
    }

    const { getCryptoUtils } = await import('./crypto-manager-options.js');
    const localCryptoUtils = await getCryptoUtils();
    if (!localCryptoUtils) {
        alert('Master password is required to save a model.');
        return;
    }

    const result = await chrome.storage.local.get('models');
    let currentModels = result.models || [];
    currentModels = removeDuplicateModels(currentModels);

    if (modelId && editingModelId === modelId) {
        // Editing an existing model
        const modelIndex = currentModels.findIndex(m => m.id === modelId);
        if (modelIndex !== -1) {
            const originalModel = currentModels[modelIndex];
            const apiKey = formData.get('apiKey');
            let encryptedApiKey;

            if (apiKey) {
                // If a new API key is provided, encrypt it
                encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKey);
            } else {
                // Otherwise, keep the existing API key
                encryptedApiKey = originalModel.apiKey;
            }

            const updatedModel = {
                id: modelId,
                label: label,
                modelRequestName: modelRequestName,
                serverEndpoint: serverEndpoint,
                contextSize: contextSize,
                promptTokenCost: promptTokenCost,
                completionTokenCost: completionTokenCost,
                temperature: temperature,
                topP: topP,
                topK: topK,
                apiKey: encryptedApiKey,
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

        }
    } else {
        // Adding a new model
        const apiKey = formData.get('apiKey');
        if (!apiKey) {
            alert('API Key is required for new models.');
            return;
        }
        const encryptedApiKey = await localCryptoUtils.encryptApiKey(apiKey);

        const newModel = {
            id: generateId(),
            label: label,
            modelRequestName: modelRequestName,
            serverEndpoint: serverEndpoint,
            contextSize: contextSize,
            promptTokenCost: promptTokenCost,
            completionTokenCost: completionTokenCost,
            temperature: temperature,
            topP: topP,
            topK: topK,
            apiKey: encryptedApiKey,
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
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
}

// Export functions
export { loadModels, handleEditModel, handleDuplicateModel, handleDeleteModel, handleModelFormSubmission, autoResizeTextarea, models, editingModelId, generateId };
// Export/Import functionality

// ─── Schema validation ────────────────────────────────────────────────────────

/**
 * Validate and sanitize an imported model object.
 * Strips unknown properties and enforces expected types.
 * @param {object} model
 * @returns {boolean} false if required fields are missing/invalid
 */
function validateModelSchema(model) {
    if (!model || typeof model !== 'object') return false;

    const requiredStringFields = ['label', 'serverEndpoint'];
    const optionalStringFields = ['id', 'modelRequestName', 'apiKey', 'systemPrompt', 'provider'];
    const boolFields = ['visionSupport', 'thinkSupport', 'webSearchSupport', 'webScrapingSupport', 'isDefault'];
    const numberFields = ['contextSize', 'maxCompletionTokens', 'promptTokenCost', 'completionTokenCost', 'temperature', 'topP', 'topK', 'webSearchPrice', 'webScrapingPrice'];
    const knownFields = new Set([...requiredStringFields, ...optionalStringFields, ...boolFields, ...numberFields]);

    // Check required fields
    for (const field of requiredStringFields) {
        if (!model[field] || typeof model[field] !== 'string' || model[field].trim() === '') return false;
    }

    // Coerce boolean fields
    for (const field of boolFields) {
        if (model[field] !== undefined) model[field] = !!model[field];
    }

    // Validate numeric fields
    for (const field of numberFields) {
        if (model[field] !== undefined && model[field] !== null) {
            const n = Number(model[field]);
            if (!isFinite(n)) return false;
            model[field] = n;
        }
    }

    // Strip unknown properties to prevent arbitrary data injection
    for (const key of Object.keys(model)) {
        if (!knownFields.has(key)) {
            console.warn(`validateModelSchema: stripping unknown field "${key}"`);
            delete model[key];
        }
    }

    return true;
}

/**
 * Validate and sanitize an imported TTS model object.
 * @param {object} model
 * @returns {boolean}
 */
function validateTtsModelSchema(model) {
    if (!model || typeof model !== 'object') return false;

    const requiredStringFields = ['label', 'serverEndpoint'];
    const optionalStringFields = ['id', 'apiKey', 'model', 'defaultVoice', 'responseFormat'];
    const boolFields = ['isDefault'];
    const numberFields = ['speed', 'price'];
    const knownFields = new Set([...requiredStringFields, ...optionalStringFields, ...boolFields, ...numberFields]);

    for (const field of requiredStringFields) {
        if (!model[field] || typeof model[field] !== 'string' || model[field].trim() === '') return false;
    }

    for (const field of boolFields) {
        if (model[field] !== undefined) model[field] = !!model[field];
    }

    for (const field of numberFields) {
        if (model[field] !== undefined && model[field] !== null) {
            const n = Number(model[field]);
            if (!isFinite(n)) return false;
            model[field] = n;
        }
    }

    for (const key of Object.keys(model)) {
        if (!knownFields.has(key)) {
            console.warn(`validateTtsModelSchema: stripping unknown field "${key}"`);
            delete model[key];
        }
    }

    return true;
}

// ─── Models Export/Import ─────────────────────────────────────────────────────

// Export Models (with encrypted API keys)
async function exportModels() {
    const { getCryptoUtils } = await import('./crypto-manager-options.js');
    const localCryptoUtils = await getCryptoUtils();
    if (!localCryptoUtils) {
        alert('Master password is required to export models.');
        return;
    }

    if (!confirm("⚠️ SECURITY WARNING ⚠️\n\n" +
        "The exported file will contain ENCRYPTED API keys.\n\n" +
        "IMPORTANT:\n" +
        "• API keys are protected by encryption\n" +
        "• However, the file still contains sensitive data\n" +
        "• Do NOT share this file with untrusted parties\n" +
        "• Do NOT upload to public locations\n" +
        "• Store in a secure location only\n" +
        "• Delete the file when no longer needed\n\n" +
        "Do you want to continue?")) {
        return;
    }

    const result = await chrome.storage.local.get('models');
    const modelsList = result.models || [];

    // Export models with ENCRYPTED keys (more secure)
    const exportData = {
        version: 1,
        exportDate: new Date().toISOString(),
        dataType: 'models',
        encrypted: true,
        models: modelsList  // Keys remain encrypted
    };

    const dataStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `models_export_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    alert('✅ Models exported successfully (with encrypted API keys)');
}

// Import Models
function importModels(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const { getCryptoUtils } = await import('./crypto-manager-options.js');
            const localCryptoUtils = await getCryptoUtils();
            if (!localCryptoUtils) {
                alert('Master password is required to import models.');
                return;
            }

            const importedData = JSON.parse(e.target.result);

            // Handle new encrypted export format
            let importedModels;
            if (importedData.version && importedData.dataType === 'models') {
                importedModels = importedData.models;
                console.log(`Importing from export version ${importedData.version}, encrypted: ${importedData.encrypted}`);
            } else if (Array.isArray(importedData)) {
                // Old format (array of models with unencrypted keys)
                console.warn('Importing from legacy format with unencrypted keys');
                importedModels = importedData;
            } else {
                alert('Invalid import file format.');
                return;
            }

            if (!Array.isArray(importedModels)) {
                alert('Invalid format: Expected array of models.');
                return;
            }

            // Process, validate, and encrypt API keys if needed
            const processedModels = await Promise.all(importedModels.map(async (model) => {
                // Ensure every imported model gets a unique ID if it doesn't have one
                if (!model.id) {
                    const { generateId } = await import('./model-manager.js');
                    model.id = generateId();
                }

                // Schema validation — strip unknown fields and coerce types
                if (!validateModelSchema(model)) {
                    console.warn(`Skipping invalid model during import: ${model.label || '(no label)'}`);
                    return null;
                }

                // Check if key needs encryption
                if (model.apiKey) {
                    try {
                        if (!localCryptoUtils.isEncrypted(model.apiKey)) {
                            model.apiKey = await localCryptoUtils.encryptApiKey(model.apiKey);
                            console.log(`Encrypted API key for model: ${model.label}`);
                        } else {
                            console.log(`API key already encrypted for model: ${model.label}`);
                        }
                    } catch (encryptionError) {
                        console.error(`Failed to encrypt API key for imported model "${model.label}".`, encryptionError);
                        alert(`Warning: Failed to process API key for model "${model.label}". It will be imported without an API key.`);
                        model.apiKey = ''; // Clear the key on failure
                    }
                }
                return model;
            }));

            const validImportedModels = processedModels.filter(model => model !== null);

            // Merge with existing models, avoiding duplicates by id
            const result = await chrome.storage.local.get('models');
            let existingModels = result.models || [];
            const existingIds = new Set(existingModels.map(m => m.id));

            const mergedModels = [
                ...existingModels,
                ...validImportedModels.filter(m => !existingIds.has(m.id))
            ];

            await chrome.storage.local.set({ models: mergedModels });
            alert(`✅ Successfully imported ${validImportedModels.length} models!`);
            const { loadModels } = await import('./model-manager.js');
            loadModels();
        } catch (err) {
            alert('Failed to import models: ' + err.message);
            console.error('Import error:', err);
        }
    };
    reader.readAsText(file);
    // Reset input value so same file can be imported again if needed
    event.target.value = '';
}

// Delete All Models
async function deleteAllModels() {
    if (confirm('Are you sure you want to delete ALL models? This action cannot be undone.')) {
        await chrome.storage.local.set({ models: [] });
        const { loadModels } = await import('./model-manager.js');
        loadModels();
        alert('All models have been deleted.');
    }
}

// ─── TTS Models Export/Import ─────────────────────────────────────────────────

// Export TTS Models — keeps keys encrypted, matching the regular model export behaviour.
async function exportTtsModels() {
    const { getCryptoUtils } = await import('./crypto-manager-options.js');
    const localCryptoUtils = await getCryptoUtils();
    if (!localCryptoUtils) {
        alert('Master password is required to export TTS models.');
        return;
    }

    if (!confirm("⚠️ SECURITY WARNING ⚠️\n\n" +
        "The exported file will contain ENCRYPTED API keys.\n\n" +
        "IMPORTANT:\n" +
        "• API keys are protected by encryption\n" +
        "• Do NOT share this file with untrusted parties\n" +
        "• Store in a secure location only\n\n" +
        "Do you want to continue?")) {
        return;
    }

    const result = await chrome.storage.local.get('ttsModels');
    const ttsModelsList = result.ttsModels || [];

    // Export with encrypted keys — do NOT decrypt before writing to disk
    const exportData = {
        version: 1,
        exportDate: new Date().toISOString(),
        dataType: 'ttsModels',
        encrypted: true,
        models: ttsModelsList
    };

    const dataStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tts_models_export_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    alert('✅ TTS models exported successfully (with encrypted API keys)');
}

// Import TTS Models
function importTtsModels(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const { getCryptoUtils } = await import('./crypto-manager-options.js');
            const localCryptoUtils = await getCryptoUtils();
            if (!localCryptoUtils) {
                alert('Master password is required to import TTS models.');
                return;
            }

            const rawData = JSON.parse(e.target.result);

            // Handle both new versioned format and legacy array format
            let importedTtsModels;
            if (rawData.version && rawData.dataType === 'ttsModels') {
                importedTtsModels = rawData.models;
                console.log(`Importing TTS models from export version ${rawData.version}, encrypted: ${rawData.encrypted}`);
            } else if (Array.isArray(rawData)) {
                console.warn('Importing TTS models from legacy array format');
                importedTtsModels = rawData;
            } else {
                alert('Invalid format: JSON must be an array of TTS models or a versioned export.');
                return;
            }

            if (!Array.isArray(importedTtsModels)) {
                alert('Invalid format: Expected array of TTS models.');
                return;
            }

            // Process, validate, and encrypt API keys before merging
            const processedTtsModels = await Promise.all(importedTtsModels.map(async (model) => {
                // Ensure every imported model gets a unique ID if it doesn't have one
                if (!model.id) {
                    const { generateId } = await import('./tts-manager.js');
                    model.id = generateId();
                }

                // Schema validation — strip unknown fields and coerce types
                if (!validateTtsModelSchema(model)) {
                    console.warn(`Skipping invalid TTS model during import: ${model.label || '(no label)'}`);
                    return null;
                }

                // Encrypt the API key if it's not already encrypted
                if (model.apiKey) {
                    try {
                        if (!localCryptoUtils.isEncrypted(model.apiKey)) {
                            model.apiKey = await localCryptoUtils.encryptApiKey(model.apiKey);
                        }
                    } catch (encryptionError) {
                        console.error(`Failed to encrypt API key for imported TTS model "${model.label}". The model will be imported without an API key.`, encryptionError);
                        model.apiKey = ''; // Clear the key on failure
                    }
                }
                return model;
            }));

            const validImportedTtsModels = processedTtsModels.filter(model => model !== null);

            // Merge with existing TTS models, avoiding duplicates by id
            const result = await chrome.storage.local.get('ttsModels');
            let existingTtsModels = result.ttsModels || [];
            const existingIds = new Set(existingTtsModels.map(m => m.id));

            const mergedTtsModels = [
                ...existingTtsModels,
                ...validImportedTtsModels.filter(m => !existingIds.has(m.id))
            ];

            await chrome.storage.local.set({ ttsModels: mergedTtsModels });
            alert(`✅ Successfully imported ${validImportedTtsModels.length} TTS models!`);
            const { loadTtsModels } = await import('./tts-manager.js');
            loadTtsModels();
        } catch (err) {
            alert('Failed to import TTS models: ' + err.message);
            console.error('TTS import error:', err);
        }
    };
    reader.readAsText(file);
    // Reset input value so same file can be imported again if needed
    event.target.value = '';
}

// Delete All TTS Models
async function deleteAllTtsModels() {
    if (confirm('Are you sure you want to delete ALL TTS models? This action cannot be undone.')) {
        await chrome.storage.local.set({ ttsModels: [] });
        const { loadTtsModels } = await import('./tts-manager.js');
        loadTtsModels();
        alert('All TTS models have been deleted.');
    }
}

export { exportModels, importModels, deleteAllModels, exportTtsModels, importTtsModels, deleteAllTtsModels };
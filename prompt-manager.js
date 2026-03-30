// Prompt management functionality

let editingPromptId = null;

// Load and display prompts
async function loadPrompts() {
    const result = await chrome.storage.local.get('prompts');
    const prompts = result.prompts || [];
    const promptsListDiv = document.getElementById('prompts-list');
    promptsListDiv.innerHTML = ''; // Clear current list

    if (prompts.length === 0) {
        promptsListDiv.innerHTML = '<p>No prompts saved yet.</p>';
        return;
    }

    prompts.forEach(prompt => {
        const promptItem = document.createElement('div');
        promptItem.classList.add('model-item'); // Re-using model-item style for consistency
        promptItem.dataset.id = prompt.id;
        promptItem.setAttribute('draggable', 'true');

        const dragHandle = document.createElement('div');
        dragHandle.classList.add('drag-handle');
        dragHandle.innerHTML = '&#x2630;'; // Hamburger icon for dragging

        const labelSpan = document.createElement('span');
        labelSpan.classList.add('model-item-label');
        labelSpan.textContent = prompt.name;

        const actionsDiv = document.createElement('div');
        actionsDiv.classList.add('model-item-actions');

        const editBtn = document.createElement('button');
        editBtn.textContent = 'Edit';
        editBtn.classList.add('edit-prompt-btn');
        editBtn.addEventListener('click', () => handleEditPrompt(prompt));

        const duplicateBtn = document.createElement('button');
        duplicateBtn.textContent = 'Duplicate';
        duplicateBtn.classList.add('duplicate-prompt-btn');
        duplicateBtn.addEventListener('click', () => handleDuplicatePrompt(prompt));

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = 'Delete';
        deleteBtn.classList.add('delete-prompt-btn');
        deleteBtn.addEventListener('click', () => handleDeletePrompt(prompt.id));

        actionsDiv.appendChild(editBtn);
        actionsDiv.appendChild(duplicateBtn);
        actionsDiv.appendChild(deleteBtn);
        promptItem.appendChild(dragHandle);
        promptItem.appendChild(labelSpan);
        promptItem.appendChild(actionsDiv);
        promptsListDiv.appendChild(promptItem);
    });
}

// Handle Duplicate Prompt
async function handleDuplicatePrompt(prompt) {
    const { generateId } = await import('./model-manager.js');
    const newPrompt = {
        id: generateId(),
        name: `Copy of ${prompt.name}`,
        text: prompt.text
    };

    const result = await chrome.storage.local.get('prompts');
    const prompts = result.prompts || [];
    prompts.push(newPrompt);

    await chrome.storage.local.set({ prompts });
    loadPrompts();
}

// Handle Edit Prompt
function handleEditPrompt(prompt) {
    editingPromptId = prompt.id;
    const promptForm = document.getElementById('prompt-form');
    promptForm.reset();
    const promptIdInput = document.getElementById('prompt-id');
    promptIdInput.value = prompt.id;
    document.getElementById('prompt-name').value = prompt.name;
    document.getElementById('prompt-text').value = prompt.text;
    const promptFormTitle = document.getElementById('prompt-form-title');
    promptFormTitle.textContent = 'Edit Prompt';
    const promptFormSection = document.getElementById('add-edit-prompt-form-container');
    promptFormSection.classList.remove('hidden');
    promptFormSection.scrollIntoView({ behavior: 'smooth' });
    const modelFormSection = document.getElementById('add-edit-model-form-container');
    modelFormSection.classList.add('hidden'); // Hide model form if open
}

// Handle Delete Prompt
async function handleDeletePrompt(promptId) {
    if (!confirm('Are you sure you want to delete this prompt?')) {
        return;
    }
    const result = await chrome.storage.local.get('prompts');
    let prompts = result.prompts || [];
    const updatedPrompts = prompts.filter(p => p.id !== promptId);
    await chrome.storage.local.set({ prompts: updatedPrompts });
    loadPrompts();
}

// Handle prompt form submission
async function handlePromptFormSubmission(event) {
    event.preventDefault();
    const promptName = document.getElementById('prompt-name').value;
    const promptText = document.getElementById('prompt-text').value;
    const promptIdInput = document.getElementById('prompt-id');
    const promptId = promptIdInput.value;

    if (!promptName || !promptText) {
        alert('Prompt name and text cannot be empty.');
        return;
    }

    const result = await chrome.storage.local.get('prompts');
    let prompts = result.prompts || [];

    if (editingPromptId) {
        const promptIndex = prompts.findIndex(p => p.id === editingPromptId);
        if (promptIndex !== -1) {
            prompts[promptIndex] = { ...prompts[promptIndex], name: promptName, text: promptText };
        }
    } else {
        const { generateId } = await import('./model-manager.js');
        const newPrompt = {
            id: generateId(),
            name: promptName,
            text: promptText
        };
        prompts.push(newPrompt);
    }

    await chrome.storage.local.set({ prompts });
    loadPrompts();
    const promptFormSection = document.getElementById('add-edit-prompt-form-container');
    promptFormSection.classList.add('hidden');
    editingPromptId = null;
}

// Export/Import Prompts
async function exportPrompts() {
    const result = await chrome.storage.local.get('prompts');
    const prompts = result.prompts || [];
    const dataStr = JSON.stringify(prompts, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'prompts_export.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function importPrompts(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const importedPrompts = JSON.parse(e.target.result);
            if (!Array.isArray(importedPrompts)) {
                alert('Invalid format: JSON must be an array of prompts.');
                return;
            }

            const result = await chrome.storage.local.get('prompts');
            let existingPrompts = result.prompts || [];
            const existingIds = new Set(existingPrompts.map(p => p.id));

            const newPrompts = importedPrompts.filter(p => !existingIds.has(p.id));
            for (const p of newPrompts) {
                if (!p.id) {
                    const { generateId } = await import('./model-manager.js');
                    p.id = generateId(); // Assign ID if missing
                }
            }

            const mergedPrompts = [...existingPrompts, ...newPrompts];
            await chrome.storage.local.set({ prompts: mergedPrompts });
            alert(`${newPrompts.length} new prompts imported successfully!`);
            loadPrompts();
        } catch (err) {
            alert('Failed to import prompts: ' + err.message);
        }
    };
    reader.readAsText(file);
    // Reset input value so same file can be imported again if needed
    event.target.value = '';
}

// Delete all prompts
async function deleteAllPrompts() {
    if (confirm('Are you sure you want to delete ALL prompts? This action cannot be undone.')) {
        await chrome.storage.local.set({ prompts: [] });
        loadPrompts();
        alert('All prompts have been deleted.');
    }
}

export { loadPrompts, handleEditPrompt, handleDeletePrompt, handleDuplicatePrompt, handlePromptFormSubmission, exportPrompts, importPrompts, deleteAllPrompts, editingPromptId };
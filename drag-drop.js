// Drag and drop functionality

let draggedItem = null;

// Drag and drop for models
function initializeModelDragDrop() {
    const modelsListDiv = document.getElementById('models-list');

    modelsListDiv.addEventListener('dragstart', e => {
        draggedItem = e.target.closest('.model-item');
        if (!draggedItem) return;
        // Use a timeout to allow the browser to create the drag image before applying the class
        setTimeout(() => {
            draggedItem.classList.add('dragging');
        }, 0);
    });

    modelsListDiv.addEventListener('dragend', e => {
        if (draggedItem) {
            draggedItem.classList.remove('dragging');
            draggedItem = null;
        }
    });

    modelsListDiv.addEventListener('dragover', e => {
        e.preventDefault(); // This is necessary to allow a drop
        const container = modelsListDiv;
        const afterElement = getDragAfterElement(container, e.clientY);
        const currentlyDragged = document.querySelector('.dragging');
        if (currentlyDragged) {
            if (afterElement == null) {
                container.appendChild(currentlyDragged);
            } else {
                container.insertBefore(currentlyDragged, afterElement);
            }
        }
    });

    modelsListDiv.addEventListener('drop', async e => {
        e.preventDefault();
        const newOrderedIds = [...modelsListDiv.querySelectorAll('.model-item')].map(item => item.dataset.id);

        // Reorder the actual models array based on the new DOM order
        const { models } = await import('./model-manager.js');
        const newModels = newOrderedIds.map(id => models.find(m => m.id === id)).filter(Boolean); // filter(Boolean) removes any undefined entries

        // Update the global models array
        models.length = 0;
        models.push(...newModels);

        // Save the new order to storage
        await chrome.storage.local.set({ models: newModels });

        // No need to call loadModels() again, as the DOM is already updated.
        // Just remove the dragging class if it's still there for any reason.
        const currentlyDragged = document.querySelector('.dragging');
        if (currentlyDragged) {
            currentlyDragged.classList.remove('dragging');
        }
    });
}

// Drag and drop for prompts
function initializePromptDragDrop() {
    const promptsListDiv = document.getElementById('prompts-list');

    promptsListDiv.addEventListener('dragstart', e => {
        draggedItem = e.target.closest('.model-item');
        if (draggedItem && promptsListDiv.contains(draggedItem)) {
            setTimeout(() => {
                draggedItem.classList.add('dragging');
            }, 0);
        }
    });

    promptsListDiv.addEventListener('dragend', e => {
        if (draggedItem && promptsListDiv.contains(draggedItem)) {
            draggedItem.classList.remove('dragging');
            draggedItem = null;
        }
    });

    promptsListDiv.addEventListener('dragover', e => {
        const container = promptsListDiv;
        if (!container.querySelector('.dragging')) return; // Only act if dragging is within this container
        e.preventDefault();
        const afterElement = getDragAfterElement(container, e.clientY);
        const currentlyDragged = document.querySelector('.dragging');
        if (currentlyDragged) {
            if (afterElement == null) {
                container.appendChild(currentlyDragged);
            } else {
                container.insertBefore(currentlyDragged, afterElement);
            }
        }
    });

    promptsListDiv.addEventListener('drop', async e => {
        e.preventDefault();
        if (!promptsListDiv.querySelector('.dragging')) return;

        const newOrderedIds = [...promptsListDiv.querySelectorAll('.model-item')].map(item => item.dataset.id);
        const result = await chrome.storage.local.get('prompts');
        const currentPrompts = result.prompts || [];

        const newPrompts = newOrderedIds.map(id => currentPrompts.find(p => p.id === id)).filter(Boolean);

        await chrome.storage.local.set({ prompts: newPrompts });

        const currentlyDragged = document.querySelector('.dragging');
        if (currentlyDragged) {
            currentlyDragged.classList.remove('dragging');
        }
    });
}

function getDragAfterElement(container, y) {
    const draggableElements = [...container.querySelectorAll('.model-item:not(.dragging)')];

    return draggableElements.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;
        if (offset < 0 && offset > closest.offset) {
            return { offset: offset, element: child };
        } else {
            return closest;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

export { initializeModelDragDrop, initializePromptDragDrop };
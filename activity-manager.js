const PAGE_SIZE = 25; // Number of items per page

function setupActivityLogListeners() {
    const fromDateInput = document.getElementById('activity-from-date');
    const toDateInput = document.getElementById('activity-to-date');
    const exportBtn = document.getElementById('export-activity-btn');
    const clearBtn = document.getElementById('clear-activity-btn');

    // Prevent click from propagating and causing the picker to close
    const stopPropagation = (e) => e.stopPropagation();
    fromDateInput.addEventListener('click', stopPropagation);
    toDateInput.addEventListener('click', stopPropagation);

    const rerender = () => {
        const fromDate = fromDateInput.value ? new Date(fromDateInput.value) : null;
        const toDate = toDateInput.value ? new Date(toDateInput.value) : null;
        // Reset to page 1 when filters change
        renderActivityLog({ fromDate, toDate, page: 1 });
    };

    fromDateInput.addEventListener('change', rerender);
    toDateInput.addEventListener('change', rerender);
    exportBtn.addEventListener('click', exportActivityToCSV);
    clearBtn.addEventListener('click', async () => {
        if (confirm('Are you sure you want to clear the entire activity log? This action cannot be undone.')) {
            await chrome.storage.local.set({ activityLog: [] });
            renderActivityLog();
        }
    });
}

async function exportActivityToCSV() {
    const fromDateInput = document.getElementById('activity-from-date');
    const toDateInput = document.getElementById('activity-to-date');
    const fromDate = fromDateInput.value ? new Date(fromDateInput.value) : null;
    const toDate = toDateInput.value ? new Date(toDateInput.value) : null;

    const { activityLog, models, ttsModels } = await chrome.storage.local.get(['activityLog', 'models', 'ttsModels']);
    if (!activityLog || activityLog.length === 0) {
        alert('No activity to export.');
        return;
    }

    const modelMap = (models || []).reduce((acc, model) => {
        acc[model.id] = model.label;
        return acc;
    }, {});

    (ttsModels || []).forEach(model => {
        modelMap[model.id] = model.label;
    });

    const filteredLog = activityLog.filter(item => {
        const itemDate = new Date(item.timestamp);
        if (fromDate && itemDate < fromDate) return false;
        if (toDate && itemDate > toDate) return false;
        return true;
    });

    if (filteredLog.length === 0) {
        alert('No activity found for the selected date range to export.');
        return;
    }

    const headers = ['Timestamp', 'Model', 'Prompt Tokens', 'Completion Tokens', 'Cost', 'Speed (tps)', 'Features', 'Finish Reason'];

    /**
     * Sanitize a string for safe CSV output.
     * Prevents Formula Injection (CSV Injection) by prefixing dangerous
     * leading characters with an apostrophe so Excel/Sheets won't
     * interpret the cell as a formula.
     */
    function sanitizeCsvField(text) {
        const str = String(text);
        if (/^[=+\-@\t\r]/.test(str)) return "'" + str;
        return str;
    }

    const rows = filteredLog.map(item => {
        const modelName = sanitizeCsvField(modelMap[item.modelId] || 'Unknown Model');
        const timestamp = new Date(item.timestamp).toISOString();
        const features = [];
        if (item.webSearchUsed) features.push(`Web Search ($${(item.webSearchCost || 0).toFixed(4)})`);
        if (item.webScrapingUsed) features.push(`Web Scraping ($${(item.webScrapingCost || 0).toFixed(4)})`);
        const featuresText = features.length > 0 ? features.join(', ') : 'None';
        return [
            `"${timestamp}"`,
            `"${modelName.replace(/"/g, '""')}"`,
            item.promptTokens,
            item.completionTokens,
            item.cost.toFixed(4),
            item.speed.toFixed(1),
            `"${featuresText}"`,
            `"${sanitizeCsvField(item.finishReason)}"`
        ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'activity_log.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function renderPaginationControls(container, totalItems, filters) {
    const currentPage = filters.page || 1;
    const totalPages = Math.ceil(totalItems / PAGE_SIZE);

    if (totalPages <= 1) {
        return; // No need for pagination
    }

    const paginationContainer = document.createElement('div');
    paginationContainer.className = 'pagination-controls kc-cluster kc-gap-2';

    const prevButton = document.createElement('button');
    prevButton.textContent = 'Previous';
    prevButton.className = 'kc-btn kc-btn--ghost';
    prevButton.disabled = currentPage === 1;
    prevButton.addEventListener('click', () => {
        renderActivityLog({ ...filters, page: currentPage - 1 });
    });

    const pageInfo = document.createElement('span');
    pageInfo.className = 'kc-text-muted';
    pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;

    const nextButton = document.createElement('button');
    nextButton.textContent = 'Next';
    nextButton.className = 'kc-btn kc-btn--ghost';
    nextButton.disabled = currentPage === totalPages;
    nextButton.addEventListener('click', () => {
        renderActivityLog({ ...filters, page: currentPage + 1 });
    });

    paginationContainer.appendChild(prevButton);
    paginationContainer.appendChild(pageInfo);
    paginationContainer.appendChild(nextButton);

    container.appendChild(paginationContainer);
}

export async function renderActivityLog(filters = {}) {
    const { fromDate, toDate, page = 1 } = filters;
    const container = document.getElementById('activity-log-container');
    if (!container) return;

    const { activityLog } = await chrome.storage.local.get('activityLog');

    container.innerHTML = '';

    if (!activityLog || activityLog.length === 0) {
        container.innerHTML = '<p class="kc-text-muted" style="text-align: center; margin-top: 20px;">No activity recorded yet.</p>';
        return;
    }

    const filteredLog = activityLog.filter(item => {
        const itemDate = new Date(item.timestamp);
        if (fromDate && itemDate < fromDate) return false;
        if (toDate && itemDate > toDate) return false;
        return true;
    });

    if (filteredLog.length === 0) {
        container.innerHTML = '<p class="kc-text-muted" style="text-align: center; margin-top: 20px;">No activity found for the selected date range.</p>';
        return;
    }

    const paginatedLog = filteredLog.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const { models, ttsModels } = await chrome.storage.local.get(['models', 'ttsModels']);
    const modelMap = (models || []).reduce((acc, model) => {
        acc[model.id] = model.label;
        return acc;
    }, {});

    (ttsModels || []).forEach(model => {
        modelMap[model.id] = model.label;
    });

    const table = document.createElement('table');
    table.className = 'activity-table';

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const headers = ['Timestamp', 'Provider / Model', 'Tokens', 'Cost', 'Speed', 'Features', 'Finish Reason'];
    headers.forEach(text => {
        const th = document.createElement('th');
        th.textContent = text;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const item of paginatedLog) {
        const row = document.createElement('tr');

        const modelName = modelMap[item.modelId] || 'Unknown Model';
        const timestamp = new Date(item.timestamp).toLocaleString();
        const tokens = `${item.promptTokens} / ${item.completionTokens}`;
        const cost = `$${item.cost.toFixed(6)}`;
        const speed = `${item.speed.toFixed(1)} tps`;

        // Build features display
        const features = [];
        if (item.webSearchUsed) {
            features.push(`🔍 $${(item.webSearchCost || 0).toFixed(4)}`);
        }
        if (item.webScrapingUsed) {
            features.push(`📄 $${(item.webScrapingCost || 0).toFixed(4)}`);
        }
        const featuresText = features.length > 0 ? features.join(' ') : '-';

        const cells = [
            timestamp,
            modelName,
            tokens,
            cost,
            speed,
            featuresText,
            item.finishReason
        ];

        cells.forEach(cellText => {
            const td = document.createElement('td');
            td.textContent = cellText;
            row.appendChild(td);
        });

        tbody.appendChild(row);
    }

    table.appendChild(tbody);
    container.appendChild(table);

    renderPaginationControls(container, filteredLog.length, filters);
}

// Initialize listeners when the module is loaded
setupActivityLogListeners();

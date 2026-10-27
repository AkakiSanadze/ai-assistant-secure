console.log('[OFFSCREEN] Offscreen document loaded');

// Listen for messages from the background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[OFFSCREEN] Received message:', message.type);

    if (message.type === 'EXTRACT_PDF_TEXT') {
        console.log('[OFFSCREEN] Starting PDF text extraction, data length:', message.data?.length);

        extractPdfText(message.data)
            .then(result => {
                console.log('[OFFSCREEN] Extraction complete, success:', result.success);
                sendResponse(result);
            })
            .catch(error => {
                console.error('[OFFSCREEN] Extraction failed:', error);
                sendResponse({ success: false, error: error.message || error.toString() });
            });

        return true; // Keep the message channel open for async response
    }

    return false;
});

async function extractPdfText(data) {
    try {
        // Set worker source
        pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.min.js');

        // Ensure data is Uint8Array
        const uint8Array = new Uint8Array(data);

        const loadingTask = pdfjsLib.getDocument({ data: uint8Array });
        const pdf = await loadingTask.promise;

        let fullText = '';
        const maxPages = 50; // Limit pages to prevent memory issues
        const numPages = Math.min(pdf.numPages, maxPages);

        for (let i = 1; i <= numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += `--- Page ${i} ---\n${pageText}\n\n`;
        }

        if (pdf.numPages > maxPages) {
            fullText += `\n[...PDF truncated after ${maxPages} pages...]`;
        }

        return { success: true, text: fullText };
    } catch (error) {
        console.error('Error extracting PDF text in offscreen document:', error);
        return {
            success: false,
            error: error.message || error.toString() || 'Unknown error in offscreen doc'
        };
    }
}

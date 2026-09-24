/**
 * Live Web Search Service (ES Module)
 * Allows any model to search the web and extract relevant snippets and links,
 * even if the provider does not have native web search.
 */

/**
 * Searches the web for a query and extracts top organic results (titles, snippets, URLs).
 * Uses DuckDuckGo HTML / Instant Answers as a zero-auth, zero-server fallback.
 * @param {string} query
 * @param {number} [maxResults=5]
 * @returns {Promise<{success: boolean, results?: Array<{title: string, snippet: string, url: string}>, error?: string}>}
 */
export async function searchWeb(query, maxResults = 5) {
    if (!query || !query.trim()) {
        return { success: false, error: 'Empty search query.' };
    }

    try {
        const cleanQuery = encodeURIComponent(query.trim());
        const searchUrl = `https://html.duckduckgo.com/html/?q=${cleanQuery}`;

        const response = await fetch(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            }
        });

        if (!response.ok) {
            // Fallback to Instant Answer API if HTML search is throttled
            return await searchInstantAnswers(cleanQuery);
        }

        const html = await response.text();
        const results = [];

        // Lightweight regex parsing of DDG HTML results
        // Result block pattern in DuckDuckGo HTML
        const resultRegex = /<a class="result__url" href="([^"]+)".*?<a class="result__snippet[^>]*>([\s\S]*?)<\/a>/gi;
        const titleRegex = /<a class="result__title"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;

        // Parse titles and links
        const titlesAndLinks = [];
        let match;
        while ((match = titleRegex.exec(html)) !== null && titlesAndLinks.length < maxResults * 2) {
            const rawUrl = match[1];
            // Decode DDG redirect URL if needed (//duckduckgo.com/l/?uddg=...)
            let finalUrl = rawUrl;
            try {
                const urlParams = new URL(rawUrl, 'https://duckduckgo.com').searchParams;
                if (urlParams.has('uddg')) {
                    finalUrl = decodeURIComponent(urlParams.get('uddg'));
                }
            } catch (_) {}

            const cleanTitle = match[2].replace(/<[^>]+>/g, '').trim();
            titlesAndLinks.push({ title: cleanTitle, url: finalUrl });
        }

        // Parse snippets
        const snippetRegex = /<a class="result__snippet[^>]*>([\s\S]*?)<\/a>/gi;
        const snippets = [];
        while ((match = snippetRegex.exec(html)) !== null && snippets.length < maxResults * 2) {
            const cleanSnippet = match[1].replace(/<[^>]+>/g, '').trim();
            snippets.push(cleanSnippet);
        }

        for (let i = 0; i < Math.min(titlesAndLinks.length, maxResults); i++) {
            results.push({
                title: titlesAndLinks[i]?.title || 'Search Result',
                url: titlesAndLinks[i]?.url || '',
                snippet: snippets[i] || ''
            });
        }

        if (results.length === 0) {
            return await searchInstantAnswers(cleanQuery);
        }

        return {
            success: true,
            query,
            results
        };

    } catch (err) {
        console.warn('[WEB_SEARCH] HTML search failed, trying instant answers API:', err);
        return await searchInstantAnswers(encodeURIComponent(query.trim()));
    }
}

/**
 * Fallback to DuckDuckGo Instant Answer API.
 */
async function searchInstantAnswers(cleanQuery) {
    try {
        const apiUrl = `https://api.duckduckgo.com/?q=${cleanQuery}&format=json&no_html=1&skip_disambig=1`;
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`HTTP status ${res.status}`);
        const data = await res.json();

        const results = [];
        if (data.AbstractText) {
            results.push({
                title: data.Heading || 'Answer',
                snippet: data.AbstractText,
                url: data.AbstractURL || ''
            });
        }

        if (Array.isArray(data.RelatedTopics)) {
            for (const topic of data.RelatedTopics.slice(0, 4)) {
                if (topic.Text && topic.FirstURL) {
                    results.push({
                        title: topic.Text.split(' - ')[0] || 'Topic',
                        snippet: topic.Text,
                        url: topic.FirstURL
                    });
                }
            }
        }

        return {
            success: true,
            query: decodeURIComponent(cleanQuery),
            results
        };
    } catch (err) {
        console.error('[WEB_SEARCH] Instant answers failed:', err);
        return { success: false, error: 'Web search unavailable: ' + err.message };
    }
}

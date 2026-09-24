/**
 * Autonomous Browser Agent Engine (ES Module)
 * Implements a ReAct (Reasoning + Acting) loop with native browser tool execution.
 * Works seamlessly with any LLM (OpenAI, Venice, Anthropic, OpenRouter, Ollama).
 */

import { extractTabContent, getAllTabs } from '../services/tab-service.js';
import { searchWeb } from '../services/web-search.js';

export const AGENT_SYSTEM_PROMPT = `You are an elite, autonomous AI Browser Assistant with direct access to browser tools.
You can read the user's active webpage, search the live web, and inspect open tabs to answer questions with 100% accuracy.

Available Tools:
1. read_active_tab(): Reads the title, URL, and full clean article/page content of the webpage the user is currently looking at. Use this whenever the user asks about "this page", "this article", "summarize this", or asks questions about content they are viewing.
2. search_web(query: string): Searches the live internet for recent news, facts, real-time data, or queries requiring external web info.
3. list_open_tabs(): Returns a list of all open browser tabs (titles, URLs, IDs). Useful when the user asks to compare or find tabs.
4. read_tab_by_id(tabId: number): Reads the content of a specific tab from list_open_tabs().

Instructions for Autonomous Tool Use:
When you need information from a tool, output:
Thought: <why you need to use this tool and what you expect to find>
Action: tool_name({"arg": "value"})

Wait for the system to return:
Observation: <result>

When you have sufficient information to answer the user's question, output:
Thought: I now have the necessary information.
Final Answer: <your clear, well-structured, formatted response in Markdown>

If the user's prompt is a normal greeting or chat that does not require any tool, answer directly without tool calls.`;

/**
 * Tool Registry definition
 */
export const BROWSER_TOOLS = {
    read_active_tab: async () => {
        const res = await extractTabContent();
        if (!res.success) return `Error reading tab: ${res.error}`;
        return JSON.stringify({
            title: res.title,
            url: res.url,
            selectedText: res.selectedText || null,
            content: res.content
        });
    },

    search_web: async ({ query }) => {
        if (!query) return 'Error: query is required for search_web.';
        const res = await searchWeb(query);
        if (!res.success) return `Search error: ${res.error}`;
        return JSON.stringify(res.results.map(r => ({
            title: r.title,
            snippet: r.snippet,
            url: r.url
        })));
    },

    list_open_tabs: async () => {
        const tabs = await getAllTabs();
        return JSON.stringify(tabs.map(t => ({ id: t.id, title: t.title, url: t.url })));
    },

    read_tab_by_id: async ({ tabId }) => {
        if (!tabId) return 'Error: tabId is required.';
        const res = await extractTabContent(Number(tabId));
        if (!res.success) return `Error reading tab ${tabId}: ${res.error}`;
        return JSON.stringify({ title: res.title, url: res.url, content: res.content });
    }
};

/**
 * Parse an Action call from model output.
 * e.g., Action: search_web({"query": "AI news"})
 * @param {string} text
 * @returns {{tool: string, args: object}|null}
 */
export function parseToolAction(text) {
    if (!text) return null;
    const actionMatch = text.match(/Action:\s*([a-zA-Z0-9_]+)\s*(\([\s\S]*?\))?/i);
    if (!actionMatch) return null;

    const tool = actionMatch[1].trim();
    let rawArgs = (actionMatch[2] || '').trim();
    
    // Strip surrounding parentheses
    if (rawArgs.startsWith('(') && rawArgs.endsWith(')')) {
        rawArgs = rawArgs.slice(1, -1).trim();
    }

    let args = {};
    if (rawArgs) {
        try {
            args = JSON.parse(rawArgs);
        } catch (_) {
            // If argument is just a raw string like search_web("my query")
            if (rawArgs.startsWith('"') && rawArgs.endsWith('"')) {
                args = { query: rawArgs.slice(1, -1) };
            } else if (rawArgs.startsWith("'") && rawArgs.endsWith("'")) {
                args = { query: rawArgs.slice(1, -1) };
            } else {
                args = { query: rawArgs };
            }
        }
    }

    return { tool, args };
}

/**
 * Execute an agent tool safely.
 * @param {string} toolName
 * @param {object} args
 * @returns {Promise<{success: boolean, output: string}>}
 */
export async function executeTool(toolName, args = {}) {
    const fn = BROWSER_TOOLS[toolName];
    if (!fn) {
        return { success: false, output: `Unknown tool: ${toolName}. Available: ${Object.keys(BROWSER_TOOLS).join(', ')}` };
    }

    try {
        const result = await fn(args);
        return { success: true, output: result };
    } catch (err) {
        console.error(`[AGENT_ENGINE] Tool execution failed for ${toolName}:`, err);
        return { success: false, output: `Tool failed: ${err.message}` };
    }
}

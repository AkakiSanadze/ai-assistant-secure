/**
 * Autonomous Browser Agent Engine (ES Module)
 * Implements a ReAct (Reasoning + Acting) loop with native browser tool execution.
 * Works seamlessly with any LLM (OpenAI, Venice, Anthropic, OpenRouter, Ollama, LM Studio, Groq).
 */

import { extractTabContent, getAllTabs } from '../services/tab-service.js';
import { searchWeb } from '../services/web-search.js';

export const AGENT_SYSTEM_PROMPT = `You are an elite, autonomous AI Browser Assistant with direct access to browser tools.
You can read the user's active webpage, search the live web, inspect open tabs, scrape URLs, and perform precise math calculations to solve user requests with 100% accuracy.

Available Tools:
1. read_active_tab(): Reads the title, URL, user selection, and full clean article/page content of the webpage currently active. Use this whenever the user asks about "this page", "this article", "summarize this", or asks questions about content they are viewing.
2. search_web(query: string): Searches the live internet for recent news, facts, real-time data, prices, documentation, or queries requiring external web info.
3. list_open_tabs(): Returns a list of all open browser tabs (titles, URLs, IDs). Useful when the user asks to compare or find tabs.
4. read_tab_by_id(tabId: number): Reads the content of a specific tab from list_open_tabs().
5. scrape_url(url: string): Fetches and extracts readable text from any specific web URL directly.
6. calculate(expression: string): Evaluates mathematical formulas and calculations with 100% precision (e.g. "125 * 4.5 + 32").

Instructions for Autonomous Tool Use:
When you need information or need to take an action, output:
Thought: <why you need to use this tool and what you expect to find>
Action: tool_name({"arg": "value"})

Wait for the system to return:
Observation: <result>

You can perform multiple steps if needed (up to 5 steps).
When you have sufficient information to answer the user's question, output:
Thought: I now have the necessary information to formulate the final answer.
Final Answer: <your clear, well-structured, formatted response in Markdown>

If the user's prompt does not require any tool, you may answer directly with Final Answer: <response>.`;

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
            content: (res.content || '').slice(0, 8000)
        });
    },

    search_web: async ({ query }) => {
        if (!query) return 'Error: query is required for search_web.';
        const res = await searchWeb(query, 5);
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
        return JSON.stringify({
            title: res.title,
            url: res.url,
            content: (res.content || '').slice(0, 8000)
        });
    },

    scrape_url: async ({ url }) => {
        if (!url) return 'Error: url is required.';
        try {
            const resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
            if (!resp.ok) return `HTTP error fetching URL: ${resp.status}`;
            const html = await resp.text();
            // Clean HTML
            const clean = html
                .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
                .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            return clean.slice(0, 6000) || 'No readable text content extracted.';
        } catch (err) {
            return `Failed to scrape URL: ${err.message}`;
        }
    },

    calculate: async ({ expression }) => {
        if (!expression) return 'Error: expression is required.';
        try {
            // Sanitize expression strictly to math characters and Math functions
            const sanitized = expression.replace(/[^0-9+\-*/().,%^ Math.sqrtpowsincoabremxPIE]/g, '');
            // Evaluate safely using Function constructor
            const evalResult = new Function(`"use strict"; return (${sanitized});`)();
            return JSON.stringify({ expression, result: evalResult });
        } catch (err) {
            return `Calculation error: ${err.message}`;
        }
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
 * Parse Thought from model output.
 * @param {string} text
 * @returns {string}
 */
export function parseThought(text) {
    if (!text) return '';
    const match = text.match(/Thought:\s*([\s\S]*?)(?=(?:Action:|Final Answer:|$))/i);
    return match ? match[1].trim() : '';
}

/**
 * Parse Final Answer from model output.
 * @param {string} text
 * @returns {string|null}
 */
export function parseFinalAnswer(text) {
    if (!text) return null;
    const match = text.match(/Final Answer:\s*([\s\S]*)$/i);
    if (match) return match[1].trim();
    return null;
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
        return { success: true, output: typeof result === 'string' ? result : JSON.stringify(result) };
    } catch (err) {
        console.error(`[AGENT_ENGINE] Tool execution failed for ${toolName}:`, err);
        return { success: false, output: `Tool failed: ${err.message}` };
    }
}

/**
 * Autonomous ReAct Agent Loop
 * Coordinates multi-step reasoning, tool execution, and synthesis.
 * 
 * @param {object} params
 * @param {object} params.modelConfig
 * @param {string} params.userPrompt
 * @param {Array} [params.conversationHistory=[]]
 * @param {Function} params.callLlmFn - async (messages) => { success: boolean, data: string, error?: string }
 * @param {Function} [params.onStepUpdate] - async (stepEvent) => void
 * @param {number} [params.maxSteps=5]
 * @returns {Promise<{success: boolean, finalAnswer: string, steps: Array, error?: string}>}
 */
export async function runAgentTask({
    modelConfig,
    userPrompt,
    conversationHistory = [],
    callLlmFn,
    onStepUpdate = async () => {},
    maxSteps = 5
}) {
    if (!userPrompt || !callLlmFn) {
        return { success: false, error: 'userPrompt and callLlmFn are required.' };
    }

    const steps = [];
    const messages = [
        { role: 'system', content: AGENT_SYSTEM_PROMPT }
    ];

    // Include recent non-system messages for conversational context
    if (Array.isArray(conversationHistory)) {
        conversationHistory.slice(-4).forEach(m => {
            if (m.role === 'user' || m.role === 'assistant') {
                messages.push({ role: m.role, content: m.content });
            }
        });
    }

    messages.push({ role: 'user', content: userPrompt });

    let finalAnswer = null;

    for (let stepIndex = 0; stepIndex < maxSteps; stepIndex++) {
        // Step notification: thinking
        await onStepUpdate({
            type: 'thinking',
            stepIndex: stepIndex + 1,
            maxSteps
        });

        const llmResult = await callLlmFn(messages);
        if (!llmResult.success) {
            return {
                success: false,
                error: `Model call failed at step ${stepIndex + 1}: ${llmResult.error || 'Unknown error'}`,
                steps
            };
        }

        const modelOutput = llmResult.data || '';
        const thought = parseThought(modelOutput);
        const action = parseToolAction(modelOutput);
        const directFinal = parseFinalAnswer(modelOutput);

        // Record thought
        if (thought) {
            await onStepUpdate({
                type: 'thought',
                stepIndex: stepIndex + 1,
                thought
            });
        }

        // If model produced Final Answer directly
        if (directFinal !== null) {
            finalAnswer = directFinal;
            steps.push({
                stepIndex: stepIndex + 1,
                thought,
                action: null,
                observation: null,
                finalAnswer
            });
            break;
        }

        // If no tool action was called, treat the whole response as the answer
        if (!action) {
            finalAnswer = modelOutput.replace(/^Thought:.*$/gim, '').trim() || modelOutput;
            steps.push({
                stepIndex: stepIndex + 1,
                thought,
                action: null,
                observation: null,
                finalAnswer
            });
            break;
        }

        // Tool Action identified
        await onStepUpdate({
            type: 'action',
            stepIndex: stepIndex + 1,
            tool: action.tool,
            args: action.args,
            thought
        });

        // Execute Tool
        const toolResult = await executeTool(action.tool, action.args);
        const observationText = toolResult.output;

        await onStepUpdate({
            type: 'observation',
            stepIndex: stepIndex + 1,
            tool: action.tool,
            output: observationText
        });

        steps.push({
            stepIndex: stepIndex + 1,
            thought,
            action,
            observation: observationText
        });

        // Feed back to LLM context
        messages.push({ role: 'assistant', content: modelOutput });
        messages.push({ role: 'user', content: `Observation: ${observationText}` });
    }

    // If max steps reached without explicit final answer, synthesize
    if (!finalAnswer) {
        await onStepUpdate({
            type: 'synthesizing',
            message: 'Synthesizing final answer from gathered observations...'
        });

        messages.push({
            role: 'user',
            content: 'You have gathered all needed observations. Now provide your Final Answer in clean Markdown.'
        });

        const synthResult = await callLlmFn(messages);
        if (synthResult.success) {
            const raw = synthResult.data || '';
            finalAnswer = parseFinalAnswer(raw) || raw.replace(/^Thought:.*$/gim, '').trim();
        } else {
            finalAnswer = 'Completed tool analysis, but encountered an issue generating final summary.';
        }
    }

    await onStepUpdate({
        type: 'final_answer',
        finalAnswer,
        steps
    });

    return {
        success: true,
        finalAnswer,
        steps
    };
}

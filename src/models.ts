/**
 * models.ts — Dynamic Ollama model detection and pi-ai Model creation
 *
 * Detects locally installed Ollama models by executing `ollama list`,
 * then creates pi-ai Model objects configured for the Ollama OpenAI-compatible API.
 */

import { execSync } from 'node:child_process';
import type { Model } from '@mariozechner/pi-ai';

/** Ollama's OpenAI-compatible API endpoint */
const OLLAMA_BASE_URL = 'http://localhost:11434/v1';

/**
 * Detects all locally installed Ollama models.
 * Executes `ollama list` and parses the output to extract model names.
 *
 * @returns Array of model name strings (e.g., ['llama3:8b', 'mistral:7b'])
 * @throws Error with helpful message if Ollama is not running or not installed
 */
export function detectOllamaModels(): string[] {
    try {
        const output = execSync('ollama list', {
            encoding: 'utf-8',
            timeout: 10000,
        });

        const lines = output.trim().split('\n');

        // Skip header line ("NAME ID SIZE MODIFIED")
        if (lines.length <= 1) {
            return [];
        }

        return lines
            .slice(1)
            .map((line) => line.trim().split(/\s+/)[0]) // First column is model name
            .filter((name) => name && name.length > 0);
    } catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : String(error);

        if (errMsg.includes('ENOENT') || errMsg.includes('not found')) {
            throw new Error(
                'Ollama is not installed. Please install it from https://ollama.ai'
            );
        }

        if (errMsg.includes('ECONNREFUSED') || errMsg.includes('connection refused')) {
            throw new Error(
                'Ollama is not running. Please start it with: ollama serve'
            );
        }

        throw new Error(`Failed to detect Ollama models: ${errMsg}`);
    }
}

/**
 * Creates a pi-ai Model object for an Ollama model.
 * Configures the model to use Ollama's OpenAI-compatible completions API.
 *
 * @param modelName - The Ollama model name (e.g., 'llama3:8b')
 * @returns A fully configured pi-ai Model for OpenAI completions
 */
export function createOllamaModel(
    modelName: string
): Model<'openai-completions'> {
    return {
        id: modelName,
        name: modelName,
        api: 'openai-completions',
        provider: 'ollama',
        baseUrl: OLLAMA_BASE_URL,
        reasoning: false,
        input: ['text'],
        cost: {
            input: 0,      // Ollama is free/local
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
        },
        contextWindow: 128000,
        maxTokens: 4096,
        compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            supportsUsageInStreaming: true,
            maxTokensField: 'max_tokens',
            requiresToolResultName: false,
            requiresAssistantAfterToolResult: false,
            requiresThinkingAsText: false,
        },
    };
}

/**
 * Detects and creates pi-ai Model objects for all locally installed Ollama models.
 *
 * @returns Array of pi-ai Model objects ready for evaluation
 */
export function getOllamaModels(): Model<'openai-completions'>[] {
    const modelNames = detectOllamaModels();
    return modelNames.map(createOllamaModel);
}

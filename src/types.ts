/**
 * types.ts — Core type definitions for llm-eval
 *
 * Defines evaluation results, session state, and re-exports
 * key pi-ai types used throughout the application.
 */

import type { Model, Context, Usage } from '@mariozechner/pi-ai';

// Re-export pi-ai types for convenience
export type { Model, Context, Usage };

/** Result of evaluating a single model against a prompt */
export interface EvaluationResult {
    modelId: string;
    output: string;
    totalTokens: number;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    timeToFirstTokenMs: number;
    totalLatencyMs: number;
    tokensPerSecond: number;
    error?: string;
}

/** Evaluation execution mode */
export type EvalMode = 'sequential' | 'concurrent';

/** Reasoning level for models that support it */
export type ReasoningLevel = 'low' | 'medium' | 'high';

/** Per-model conversation context tracking */
export interface ModelContext {
    modelId: string;
    context: Context;
}

/** Session state for the interactive CLI */
export interface SessionState {
    models: Model<'openai-completions'>[];
    activeModelIndex: number;
    modelContexts: Map<string, Context>;
    evaluationHistory: EvaluationResult[][];
    evalMode: EvalMode;
    reasoningLevel?: ReasoningLevel;
    systemPrompt: string;
}

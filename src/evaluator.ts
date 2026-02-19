/**
 * evaluator.ts — Model evaluation engine with streaming support
 *
 * Evaluates models using pi-ai's streamSimple function, capturing
 * real-time output, timing metrics, and token usage.
 */

import { streamSimple } from '@mariozechner/pi-ai';
import chalk from 'chalk';
import type { Model, Context, SimpleStreamOptions } from '@mariozechner/pi-ai';
import type { EvaluationResult, EvalMode } from './types.js';
import { computeTokensPerSecond } from './metrics.js';

/**
 * Evaluates a single model against a given context.
 * Streams output to the console in real-time with model name prefix.
 *
 * @param model - The pi-ai Model to evaluate
 * @param context - The conversation context (system prompt + messages)
 * @param options - Optional streaming options (reasoning level, etc.)
 * @returns EvaluationResult with full output text and metrics
 */
export async function evaluateModel(
    model: Model<'openai-completions'>,
    context: Context,
    options?: SimpleStreamOptions
): Promise<EvaluationResult> {
    const startTime = performance.now();
    let firstTokenTime: number | null = null;
    let fullOutput = '';

    const prefix = chalk.cyan.bold(`[${model.id}]`);

    try {
        // Start the pi-ai streaming call
        // Ollama doesn't need an API key, but pi-ai requires one for openai-completions.
        // Pass a dummy key so the provider doesn't throw.
        const mergedOptions: SimpleStreamOptions = { apiKey: 'ollama', ...options };
        const eventStream = streamSimple(model, context, mergedOptions);

        process.stdout.write(`\n${prefix} ${chalk.dim('Streaming...')}\n`);

        // Consume the async event stream
        for await (const event of eventStream) {
            switch (event.type) {
                case 'text_delta': {
                    // Capture time-to-first-token
                    if (firstTokenTime === null) {
                        firstTokenTime = performance.now();
                    }
                    fullOutput += event.delta;
                    process.stdout.write(event.delta);
                    break;
                }

                case 'done': {
                    const endTime = performance.now();
                    const totalLatencyMs = Math.round(endTime - startTime);
                    const ttfbMs =
                        firstTokenTime !== null
                            ? Math.round(firstTokenTime - startTime)
                            : totalLatencyMs;

                    const usage = event.message.usage;
                    const outputTokens = usage.output || 0;
                    const inputTokens = usage.input || 0;
                    const totalTokens = usage.totalTokens || inputTokens + outputTokens;
                    const cost = usage.cost?.total ?? 0;

                    const tps = computeTokensPerSecond(outputTokens, totalLatencyMs);

                    process.stdout.write('\n');
                    process.stdout.write(
                        `${prefix} ${chalk.green('✓')} ${chalk.dim(
                            `${totalTokens} tokens | ${totalLatencyMs}ms | ${tps.toFixed(1)} t/s`
                        )}\n`
                    );

                    return {
                        modelId: model.id,
                        output: fullOutput,
                        totalTokens,
                        inputTokens,
                        outputTokens,
                        cost,
                        timeToFirstTokenMs: ttfbMs,
                        totalLatencyMs,
                        tokensPerSecond: Math.round(tps * 10) / 10,
                    };
                }

                case 'error': {
                    const endTime = performance.now();
                    const errorMsg =
                        event.error.errorMessage || 'Unknown streaming error';
                    process.stdout.write('\n');
                    process.stdout.write(
                        `${prefix} ${chalk.red('✗')} ${chalk.red(errorMsg)}\n`
                    );

                    return {
                        modelId: model.id,
                        output: fullOutput,
                        totalTokens: 0,
                        inputTokens: 0,
                        outputTokens: 0,
                        cost: 0,
                        timeToFirstTokenMs: 0,
                        totalLatencyMs: Math.round(endTime - startTime),
                        tokensPerSecond: 0,
                        error: errorMsg,
                    };
                }
            }
        }

        // Fallback if stream ends without done/error event
        const endTime = performance.now();
        return {
            modelId: model.id,
            output: fullOutput,
            totalTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            cost: 0,
            timeToFirstTokenMs: firstTokenTime
                ? Math.round(firstTokenTime - startTime)
                : 0,
            totalLatencyMs: Math.round(endTime - startTime),
            tokensPerSecond: 0,
        };
    } catch (error: unknown) {
        const endTime = performance.now();
        const errorMsg = error instanceof Error ? error.message : String(error);

        process.stdout.write('\n');
        process.stdout.write(
            `${prefix} ${chalk.red('✗ Error:')} ${chalk.red(errorMsg)}\n`
        );

        return {
            modelId: model.id,
            output: fullOutput,
            totalTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            cost: 0,
            timeToFirstTokenMs: 0,
            totalLatencyMs: Math.round(endTime - startTime),
            tokensPerSecond: 0,
            error: errorMsg,
        };
    }
}

/**
 * Evaluates multiple models against the same context.
 * Supports both sequential and concurrent execution modes.
 *
 * @param models - Array of pi-ai Models to evaluate
 * @param context - Shared conversation context
 * @param mode - 'sequential' (one at a time) or 'concurrent' (all at once)
 * @param options - Optional streaming options
 * @returns Array of EvaluationResults, one per model
 */
export async function evaluateAllModels(
    models: Model<'openai-completions'>[],
    context: Context,
    mode: EvalMode = 'sequential',
    options?: SimpleStreamOptions
): Promise<EvaluationResult[]> {
    console.log(
        chalk.yellow.bold(
            `\n${'═'.repeat(60)}\n  Evaluating ${models.length} model${models.length > 1 ? 's' : ''} (${mode} mode)\n${'═'.repeat(60)}`
        )
    );

    if (mode === 'concurrent') {
        // Run all models in parallel
        const results = await Promise.allSettled(
            models.map((model) => evaluateModel(model, context, options))
        );

        return results.map((result, i) => {
            if (result.status === 'fulfilled') {
                return result.value;
            }
            return {
                modelId: models[i].id,
                output: '',
                totalTokens: 0,
                inputTokens: 0,
                outputTokens: 0,
                cost: 0,
                timeToFirstTokenMs: 0,
                totalLatencyMs: 0,
                tokensPerSecond: 0,
                error: result.reason?.message || 'Evaluation failed',
            };
        });
    }

    // Sequential mode — evaluate one at a time
    const results: EvaluationResult[] = [];
    for (const model of models) {
        const result = await evaluateModel(model, context, options);
        results.push(result);
    }
    return results;
}

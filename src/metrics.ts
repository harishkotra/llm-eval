/**
 * metrics.ts — Metrics computation helpers
 *
 * Provides utility functions for calculating performance metrics
 * and identifying best-performing models.
 */

import type { EvaluationResult } from './types.js';

/**
 * Computes tokens per second from output token count and latency.
 */
export function computeTokensPerSecond(
    outputTokens: number,
    totalLatencyMs: number
): number {
    if (totalLatencyMs <= 0 || outputTokens <= 0) return 0;
    return (outputTokens / totalLatencyMs) * 1000;
}

/**
 * Calculates basic similarity scores between model outputs.
 * Uses Jaccard word-overlap similarity against the average word set.
 *
 * @param outputs - Array of model output strings
 * @returns Array of similarity scores (0-1) for each output
 */
export function computeSimilarityScores(outputs: string[]): number[] {
    if (outputs.length <= 1) return outputs.map(() => 1.0);

    // Tokenize each output into word sets
    const wordSets = outputs.map(
        (text) =>
            new Set(
                text
                    .toLowerCase()
                    .replace(/[^\w\s]/g, '')
                    .split(/\s+/)
                    .filter((w) => w.length > 2)
            )
    );

    // Build a union of all words
    const allWords = new Set<string>();
    wordSets.forEach((ws) => ws.forEach((w) => allWords.add(w)));

    // Compare each output against all others using Jaccard similarity
    return wordSets.map((setA, i) => {
        const otherSets = wordSets.filter((_, j) => j !== i);
        const avgSimilarity =
            otherSets.reduce((sum, setB) => {
                const intersection = new Set([...setA].filter((w) => setB.has(w)));
                const union = new Set([...setA, ...setB]);
                return sum + (union.size > 0 ? intersection.size / union.size : 0);
            }, 0) / otherSets.length;
        return Math.round(avgSimilarity * 100) / 100;
    });
}

/**
 * Finds the model with the best value for a given numeric metric.
 *
 * @param results - Evaluation results to compare
 * @param metric - The metric key to compare
 * @param mode - 'max' for highest is best, 'min' for lowest is best
 * @returns modelId of the best performer, or undefined if no valid results
 */
export function findBest(
    results: EvaluationResult[],
    metric: keyof Pick<
        EvaluationResult,
        'tokensPerSecond' | 'totalLatencyMs' | 'timeToFirstTokenMs' | 'totalTokens'
    >,
    mode: 'max' | 'min' = 'max'
): string | undefined {
    const validResults = results.filter((r) => !r.error && r[metric] > 0);
    if (validResults.length === 0) return undefined;

    const best = validResults.reduce((a, b) => {
        if (mode === 'max') return a[metric] > b[metric] ? a : b;
        return a[metric] < b[metric] ? a : b;
    });

    return best.modelId;
}

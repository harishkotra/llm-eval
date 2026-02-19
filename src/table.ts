/**
 * table.ts — Comparison table renderer
 *
 * Renders evaluation results in a clean, color-coded CLI table
 * with highlights for best-performing models.
 */

import Table from 'cli-table3';
import chalk from 'chalk';
import type { Model } from '@mariozechner/pi-ai';
import type { EvaluationResult } from './types.js';
import { findBest, computeSimilarityScores } from './metrics.js';

/**
 * Renders a comparison table of evaluation results.
 * Highlights the fastest model, highest TPS, and lowest TTFB.
 */
export function renderComparisonTable(results: EvaluationResult[]): void {
    if (results.length === 0) {
        console.log(chalk.yellow('No results to display.'));
        return;
    }

    // Identify best performers
    const fastestModel = findBest(results, 'totalLatencyMs', 'min');
    const highestTPS = findBest(results, 'tokensPerSecond', 'max');
    const lowestTTFB = findBest(results, 'timeToFirstTokenMs', 'min');

    // Calculate similarity scores if multiple results
    const outputs = results.filter((r) => !r.error).map((r) => r.output);
    const similarities =
        outputs.length > 1 ? computeSimilarityScores(outputs) : [];

    const table = new Table({
        head: [
            chalk.white.bold('Model'),
            chalk.white.bold('In Tokens'),
            chalk.white.bold('Out Tokens'),
            chalk.white.bold('Total'),
            chalk.white.bold('Latency'),
            chalk.white.bold('TTFB'),
            chalk.white.bold('TPS'),
            chalk.white.bold('Cost'),
            ...(similarities.length > 0 ? [chalk.white.bold('Similarity')] : []),
        ],
        style: {
            head: [],
            border: ['gray'],
        },
        colWidths: [22, 12, 12, 10, 12, 10, 10, 10, ...(similarities.length > 0 ? [12] : [])],
    });

    let simIdx = 0;
    for (const result of results) {
        if (result.error) {
            table.push([
                chalk.red(truncate(result.modelId, 20)),
                chalk.red('ERR'),
                chalk.red('ERR'),
                chalk.red('ERR'),
                chalk.red(`${result.totalLatencyMs}ms`),
                chalk.red('—'),
                chalk.red('—'),
                chalk.red('—'),
                ...(similarities.length > 0 ? [chalk.red('—')] : []),
            ]);
            continue;
        }

        const isFastest = result.modelId === fastestModel;
        const isHighTPS = result.modelId === highestTPS;
        const isLowestTTFB = result.modelId === lowestTTFB;

        const modelLabel = isFastest
            ? chalk.green.bold(`⚡ ${truncate(result.modelId, 18)}`)
            : truncate(result.modelId, 20);

        const latencyStr = isFastest
            ? chalk.green.bold(`${result.totalLatencyMs}ms`)
            : `${result.totalLatencyMs}ms`;

        const tpsStr = isHighTPS
            ? chalk.cyan.bold(`${result.tokensPerSecond}`)
            : `${result.tokensPerSecond}`;

        const ttfbStr = isLowestTTFB
            ? chalk.green(`${result.timeToFirstTokenMs}ms`)
            : `${result.timeToFirstTokenMs}ms`;

        const costStr =
            result.cost > 0 ? `$${result.cost.toFixed(6)}` : chalk.dim('$0.00');

        const row: string[] = [
            modelLabel,
            String(result.inputTokens),
            String(result.outputTokens),
            String(result.totalTokens),
            latencyStr,
            ttfbStr,
            tpsStr,
            costStr,
        ];

        if (similarities.length > 0) {
            row.push(`${(similarities[simIdx] * 100).toFixed(0)}%`);
            simIdx++;
        }

        table.push(row);
    }

    console.log(
        chalk.yellow.bold(`\n${'─'.repeat(60)}\n  📊 Comparison Results\n${'─'.repeat(60)}`)
    );
    console.log(table.toString());

    // Legend
    const legends: string[] = [];
    if (fastestModel)
        legends.push(chalk.green('⚡ = Fastest (lowest latency)'));
    if (highestTPS) legends.push(chalk.cyan('● = Highest TPS'));
    if (legends.length > 0) {
        console.log(chalk.dim(`  ${legends.join('  |  ')}`));
    }
}

/**
 * Renders a list of detected models with an indicator for the active one.
 */
export function renderModelList(
    models: Model<'openai-completions'>[],
    activeIndex: number
): void {
    console.log(chalk.yellow.bold('\n📦 Available Ollama Models:'));
    models.forEach((model, index) => {
        const indicator = index === activeIndex ? chalk.green.bold(' ▸ ') : '   ';
        const label =
            index === activeIndex
                ? chalk.green.bold(model.id)
                : chalk.white(model.id);
        console.log(`${indicator}${index + 1}. ${label}`);
    });
    console.log();
}

/**
 * Renders a summary of model outputs for quick comparison.
 */
export function renderOutputSummary(results: EvaluationResult[]): void {
    console.log(
        chalk.yellow.bold(`\n${'─'.repeat(60)}\n  📝 Output Summary\n${'─'.repeat(60)}`)
    );

    for (const result of results) {
        const header = result.error
            ? chalk.red(`[${result.modelId}] ✗ Error: ${result.error}`)
            : chalk.cyan.bold(`[${result.modelId}]`);

        console.log(`\n${header}`);

        if (!result.error) {
            // Show first 200 chars of output
            const preview =
                result.output.length > 200
                    ? result.output.slice(0, 200) + chalk.dim('...')
                    : result.output;
            console.log(chalk.dim(preview));
        }
    }
}

/** Truncates a string to maxLen, adding ellipsis if needed */
function truncate(str: string, maxLen: number): string {
    if (str.length <= maxLen) return str;
    return str.slice(0, maxLen - 1) + '…';
}

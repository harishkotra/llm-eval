/**
 * index.ts — CLI entry point for llm-eval
 *
 * Detects local Ollama models, displays a welcome banner,
 * and launches the interactive evaluation session.
 */

import chalk from 'chalk';
import { getOllamaModels } from './models.js';
import { startSession } from './session.js';

/**
 * Displays the application banner.
 */
function showBanner(): void {
    console.log(
        chalk.cyan.bold(`
╔══════════════════════════════════════════════════╗
║                                                  ║
║   ⚡  llm-eval  —  Multi-Model Evaluator         ║
║                                                  ║
║   Powered by @mariozechner/pi-ai                 ║
║   Evaluates Ollama models side-by-side           ║
║                                                  ║
╚══════════════════════════════════════════════════╝
`)
    );
}

/**
 * Main application entry point.
 */
async function main(): Promise<void> {
    showBanner();

    // Step 1: Detect Ollama models
    console.log(chalk.dim('🔍 Detecting local Ollama models...\n'));

    try {
        const models = getOllamaModels();

        if (models.length === 0) {
            console.log(
                chalk.red.bold('No Ollama models found!')
            );
            console.log(
                chalk.yellow(
                    'Install a model first:\n  ollama pull llama3.2\n  ollama pull qwen2.5-coder:7b\n'
                )
            );
            process.exit(1);
        }

        console.log(
            chalk.green.bold(`✓ Detected ${models.length} Ollama model${models.length > 1 ? 's' : ''}:`)
        );
        models.forEach((m) => {
            console.log(chalk.white(`  • ${m.id}`));
        });

        console.log(
            chalk.dim(
                `\n  Provider: ${chalk.white('ollama')}  |  API: ${chalk.white('openai-completions')}  |  Base: ${chalk.white(models[0].baseUrl)}`
            )
        );

        // Step 2: Launch interactive session
        await startSession(models);
    } catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : String(error);
        console.log(chalk.red.bold(`\n✗ ${errMsg}`));
        console.log(
            chalk.yellow.dim('\nTroubleshooting:')
        );
        console.log(chalk.dim('  1. Ensure Ollama is installed: https://ollama.ai'));
        console.log(chalk.dim('  2. Start Ollama: ollama serve'));
        console.log(chalk.dim('  3. Install a model: ollama pull llama3.2'));
        process.exit(1);
    }
}

main().catch((err) => {
    console.error(chalk.red('Fatal error:'), err);
    process.exit(1);
});

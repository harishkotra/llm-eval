/**
 * session.ts — Interactive CLI session manager
 *
 * Provides a REPL-style interface for evaluating models,
 * switching between them, and managing conversation context.
 */

import * as readline from 'node:readline';
import * as fs from 'node:fs';
import chalk from 'chalk';
import { select } from '@inquirer/prompts';
import type { Model, Context, SimpleStreamOptions } from '@mariozechner/pi-ai';
import type {
    EvaluationResult,
    EvalMode,
    ReasoningLevel,
    SessionState,
} from './types.js';
import { evaluateModel, evaluateAllModels } from './evaluator.js';
import { renderComparisonTable, renderModelList, renderOutputSummary } from './table.js';

const SYSTEM_PROMPT = 'You are a helpful AI assistant.';

/**
 * Creates initial session state from detected models.
 */
function createSession(
    models: Model<'openai-completions'>[]
): SessionState {
    const modelContexts = new Map<string, Context>();

    // Initialize empty context for each model
    for (const model of models) {
        modelContexts.set(model.id, {
            systemPrompt: SYSTEM_PROMPT,
            messages: [],
        });
    }

    return {
        models,
        activeModelIndex: 0,
        modelContexts,
        evaluationHistory: [],
        evalMode: 'sequential',
        systemPrompt: SYSTEM_PROMPT,
    };
}

/**
 * Gets or creates the conversation context for a specific model.
 */
function getContext(state: SessionState, modelId: string): Context {
    let ctx = state.modelContexts.get(modelId);
    if (!ctx) {
        ctx = { systemPrompt: state.systemPrompt, messages: [] };
        state.modelContexts.set(modelId, ctx);
    }
    return ctx;
}

/**
 * Builds stream options based on current session state.
 */
function buildStreamOptions(
    state: SessionState
): SimpleStreamOptions | undefined {
    if (state.reasoningLevel) {
        return { reasoning: state.reasoningLevel };
    }
    return undefined;
}

/**
 * Displays help text with available commands.
 */
function showHelp(): void {
    console.log(
        chalk.yellow.bold(`
${'─'.repeat(50)}
  📖 Available Commands
${'─'.repeat(50)}

  ${chalk.cyan('/compare')}     Run prompt across ALL models
  ${chalk.cyan('/switch')}      Select a different model
  ${chalk.cyan('/models')}      List all available models
  ${chalk.cyan('/mode')}        Toggle sequential ↔ concurrent
  ${chalk.cyan('/reason')} ${chalk.dim('<level>')}  Set reasoning: low | medium | high | off
  ${chalk.cyan('/export')}      Export last results to JSON
  ${chalk.cyan('/history')}     Show conversation history
  ${chalk.cyan('/clear')}       Reset conversation context
  ${chalk.cyan('/help')}        Show this help
  ${chalk.cyan('/exit')}        Exit llm-eval

  ${chalk.dim('Or just type a prompt to evaluate with the active model.')}
`)
    );
}

/**
 * Handles the /switch command: interactive model selection.
 */
async function handleSwitch(state: SessionState): Promise<void> {
    const choices = state.models.map((m, i) => ({
        name: `${m.id}${i === state.activeModelIndex ? chalk.green(' (active)') : ''}`,
        value: i,
    }));

    try {
        const selected = await select({
            message: 'Select a model:',
            choices,
        });

        state.activeModelIndex = selected;
        const activeModel = state.models[state.activeModelIndex];
        console.log(chalk.green(`\n✓ Switched to ${chalk.bold(activeModel.id)}`));
        console.log(
            chalk.dim(
                `  Context: ${getContext(state, activeModel.id).messages.length} messages`
            )
        );
    } catch {
        // User cancelled selection
    }
}

/**
 * Handles the /compare command: evaluate across all models.
 */
async function handleCompare(
    state: SessionState,
    rl: readline.Interface
): Promise<void> {
    const prompt = await question(rl, chalk.magenta('Compare prompt: '));
    if (!prompt.trim()) {
        console.log(chalk.yellow('Empty prompt, skipping.'));
        return;
    }

    // Add user message to all model contexts
    const timestamp = Date.now();
    for (const model of state.models) {
        const ctx = getContext(state, model.id);
        ctx.messages.push({ role: 'user', content: prompt, timestamp });
    }

    // Build contexts array with user message added
    const contexts = state.models.map((m) => getContext(state, m.id));
    const options = buildStreamOptions(state);

    const results = await evaluateAllModels(
        state.models,
        contexts[0], // All contexts share the same messages for comparison
        state.evalMode,
        options
    );

    // Store assistant responses in per-model contexts
    for (const result of results) {
        if (!result.error) {
            const ctx = getContext(state, result.modelId);
            ctx.messages.push({
                role: 'assistant',
                content: [{ type: 'text', text: result.output }],
                api: 'openai-completions',
                provider: 'ollama',
                model: result.modelId,
                usage: {
                    input: result.inputTokens,
                    output: result.outputTokens,
                    cacheRead: 0,
                    cacheWrite: 0,
                    totalTokens: result.totalTokens,
                    cost: {
                        input: 0,
                        output: 0,
                        cacheRead: 0,
                        cacheWrite: 0,
                        total: result.cost,
                    },
                },
                stopReason: 'stop',
                timestamp: Date.now(),
            });
        }
    }

    state.evaluationHistory.push(results);
    renderComparisonTable(results);
}

/**
 * Handles a regular prompt: evaluate with the active model.
 */
async function handlePrompt(
    state: SessionState,
    prompt: string
): Promise<void> {
    const activeModel = state.models[state.activeModelIndex];
    const ctx = getContext(state, activeModel.id);

    // Add user message
    ctx.messages.push({
        role: 'user',
        content: prompt,
        timestamp: Date.now(),
    });

    const options = buildStreamOptions(state);
    const result = await evaluateModel(activeModel, ctx, options);

    // Store assistant response in context for multi-turn
    if (!result.error) {
        ctx.messages.push({
            role: 'assistant',
            content: [{ type: 'text', text: result.output }],
            api: 'openai-completions',
            provider: 'ollama',
            model: result.modelId,
            usage: {
                input: result.inputTokens,
                output: result.outputTokens,
                cacheRead: 0,
                cacheWrite: 0,
                totalTokens: result.totalTokens,
                cost: {
                    input: 0,
                    output: 0,
                    cacheRead: 0,
                    cacheWrite: 0,
                    total: result.cost,
                },
            },
            stopReason: 'stop',
            timestamp: Date.now(),
        });
    }

    state.evaluationHistory.push([result]);
    renderComparisonTable([result]);
}

/**
 * Handles the /export command: saves last evaluation results to JSON.
 */
function handleExport(state: SessionState): void {
    if (state.evaluationHistory.length === 0) {
        console.log(chalk.yellow('No evaluation results to export.'));
        return;
    }

    const lastResults = state.evaluationHistory[state.evaluationHistory.length - 1];
    const filename = `llm-eval-results-${Date.now()}.json`;

    const exportData = {
        timestamp: new Date().toISOString(),
        evalMode: state.evalMode,
        reasoningLevel: state.reasoningLevel || 'none',
        results: lastResults.map((r) => ({
            ...r,
            output: r.output.slice(0, 500) + (r.output.length > 500 ? '...' : ''),
        })),
    };

    fs.writeFileSync(filename, JSON.stringify(exportData, null, 2));
    console.log(chalk.green(`\n✓ Results exported to ${chalk.bold(filename)}`));
}

/**
 * Handles the /history command: shows conversation messages.
 */
function handleHistory(state: SessionState): void {
    const activeModel = state.models[state.activeModelIndex];
    const ctx = getContext(state, activeModel.id);

    if (ctx.messages.length === 0) {
        console.log(chalk.yellow('No conversation history yet.'));
        return;
    }

    console.log(
        chalk.yellow.bold(
            `\n📜 Conversation History [${activeModel.id}] (${ctx.messages.length} messages)`
        )
    );

    for (const msg of ctx.messages) {
        if (msg.role === 'user') {
            const content = typeof msg.content === 'string' ? msg.content : '[complex content]';
            console.log(chalk.blue(`\n  You: ${content}`));
        } else if (msg.role === 'assistant') {
            const text = msg.content
                .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
                .map((c) => c.text)
                .join('');
            const preview =
                text.length > 150 ? text.slice(0, 150) + '...' : text;
            console.log(chalk.green(`\n  ${msg.model}: ${preview}`));
        }
    }
    console.log();
}

/**
 * Handles the /reason command: sets the reasoning level.
 */
function handleReason(state: SessionState, level: string): void {
    const validLevels: ReasoningLevel[] = ['low', 'medium', 'high'];
    if (level === 'off') {
        state.reasoningLevel = undefined;
        console.log(chalk.green('✓ Reasoning disabled'));
        return;
    }
    if (validLevels.includes(level as ReasoningLevel)) {
        state.reasoningLevel = level as ReasoningLevel;
        console.log(chalk.green(`✓ Reasoning set to ${chalk.bold(level)}`));
    } else {
        console.log(
            chalk.red(`Invalid level. Use: ${validLevels.join(', ')} or off`)
        );
    }
}

/**
 * Promisified readline question.
 */
function question(
    rl: readline.Interface,
    prompt: string
): Promise<string> {
    return new Promise((resolve) => {
        rl.question(prompt, (answer) => {
            resolve(answer);
        });
    });
}

/**
 * Starts the interactive CLI session.
 * This is the main loop that handles user input and dispatches commands.
 */
export async function startSession(
    models: Model<'openai-completions'>[]
): Promise<void> {
    const state = createSession(models);
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    renderModelList(models, state.activeModelIndex);
    showHelp();

    const activeModel = () => state.models[state.activeModelIndex];

    // Main REPL loop
    let running = true;
    while (running) {
        const prompt = await question(
            rl,
            chalk.bold(
                `${chalk.cyan(`[${activeModel().id}]`)} ${chalk.white('>')} `
            )
        );
        const trimmed = prompt.trim();

        if (!trimmed) continue;

        // Handle slash commands
        if (trimmed.startsWith('/')) {
            const [command, ...args] = trimmed.split(/\s+/);

            switch (command.toLowerCase()) {
                case '/exit':
                case '/quit':
                    running = false;
                    console.log(chalk.dim('\nGoodbye! 👋\n'));
                    break;

                case '/help':
                    showHelp();
                    break;

                case '/switch':
                    await handleSwitch(state);
                    break;

                case '/compare':
                    await handleCompare(state, rl);
                    break;

                case '/models':
                    renderModelList(models, state.activeModelIndex);
                    break;

                case '/mode':
                    state.evalMode =
                        state.evalMode === 'sequential' ? 'concurrent' : 'sequential';
                    console.log(
                        chalk.green(
                            `✓ Evaluation mode: ${chalk.bold(state.evalMode)}`
                        )
                    );
                    break;

                case '/reason':
                    handleReason(state, args[0] || '');
                    break;

                case '/export':
                    handleExport(state);
                    break;

                case '/history':
                    handleHistory(state);
                    break;

                case '/clear':
                    for (const model of models) {
                        state.modelContexts.set(model.id, {
                            systemPrompt: state.systemPrompt,
                            messages: [],
                        });
                    }
                    state.evaluationHistory = [];
                    console.log(
                        chalk.green('✓ Conversation context cleared for all models')
                    );
                    break;

                default:
                    console.log(
                        chalk.red(`Unknown command: ${command}. Type /help for options.`)
                    );
            }
        } else {
            // Regular prompt — evaluate with active model
            await handlePrompt(state, trimmed);
        }
    }

    rl.close();
}

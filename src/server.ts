/**
 * server.ts — Express API server for llm-eval web frontend
 *
 * Exposes REST + SSE endpoints for model detection and evaluation.
 * Serves static frontend from public/ directory.
 */

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { streamSimple } from '@mariozechner/pi-ai';
import type { Context, SimpleStreamOptions } from '@mariozechner/pi-ai';
import chalk from 'chalk';
import { getOllamaModels, createOllamaModel } from './models.js';
import { computeTokensPerSecond } from './metrics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// ── GET /api/models ──────────────────────────────────────────────
// Returns list of detected Ollama models
app.get('/api/models', (_req, res) => {
    try {
        const models = getOllamaModels();
        res.json({
            models: models.map((m) => ({
                id: m.id,
                name: m.name,
                provider: m.provider,
                contextWindow: m.contextWindow,
                maxTokens: m.maxTokens,
            })),
        });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        res.status(500).json({ error: msg });
    }
});

// ── POST /api/evaluate ───────────────────────────────────────────
// Evaluates a single model. Streams results via SSE.
// Body: { modelId: string, prompt: string, systemPrompt?: string, history?: Message[] }
app.post('/api/evaluate', async (req, res) => {
    const { modelId, prompt, systemPrompt, history } = req.body;

    if (!modelId || !prompt) {
        res.status(400).json({ error: 'modelId and prompt are required' });
        return;
    }

    // Set SSE headers
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    const model = createOllamaModel(modelId);
    console.log(chalk.cyan(`  → [${modelId}] evaluating: "${prompt.slice(0, 50)}..."`));
    const context: Context = {
        systemPrompt: systemPrompt || 'You are a helpful AI assistant.',
        messages: [
            ...(history || []),
            { role: 'user' as const, content: prompt, timestamp: Date.now() },
        ],
    };

    const startTime = performance.now();
    let firstTokenTime: number | null = null;
    let fullOutput = '';

    try {
        const options: SimpleStreamOptions = { apiKey: 'ollama' };
        const eventStream = streamSimple(model, context, options);
        for await (const event of eventStream) {
            if (res.closed) break;

            switch (event.type) {
                case 'text_delta': {
                    if (firstTokenTime === null) {
                        firstTokenTime = performance.now();
                        res.write(`data: ${JSON.stringify({ type: 'ttfb', ttfbMs: Math.round(firstTokenTime - startTime) })}\n\n`);
                    }
                    fullOutput += event.delta;
                    res.write(`data: ${JSON.stringify({ type: 'text_delta', delta: event.delta })}\n\n`);
                    break;
                }

                case 'done': {
                    const endTime = performance.now();
                    const totalLatencyMs = Math.round(endTime - startTime);
                    const ttfbMs = firstTokenTime ? Math.round(firstTokenTime - startTime) : totalLatencyMs;
                    const usage = event.message.usage;
                    const outputTokens = usage?.output || 0;
                    const inputTokens = usage?.input || 0;
                    const totalTokens = usage?.totalTokens || inputTokens + outputTokens;
                    const tps = computeTokensPerSecond(outputTokens, totalLatencyMs);
                    console.log(chalk.green(`  ✓ [${modelId}] done — ${totalTokens} tokens, ${totalLatencyMs}ms`));

                    res.write(`data: ${JSON.stringify({
                        type: 'done',
                        modelId,
                        metrics: {
                            totalTokens,
                            inputTokens,
                            outputTokens,
                            cost: usage?.cost?.total ?? 0,
                            timeToFirstTokenMs: ttfbMs,
                            totalLatencyMs,
                            tokensPerSecond: Math.round(tps * 10) / 10,
                        },
                    })}\n\n`);
                    break;
                }

                case 'error': {
                    const errorMsg = event.error?.errorMessage || 'Unknown streaming error';
                    console.log(chalk.red(`  ✗ [${modelId}] error — ${errorMsg}`));
                    res.write(`data: ${JSON.stringify({ type: 'error', error: errorMsg })}\n\n`);
                    break;
                }
            }
        }
    } catch (error: unknown) {
        console.error(chalk.red(`  ✗ [${modelId}] caught error:`), error);
        const errorMsg = error instanceof Error ? error.message : String(error);
        res.write(`data: ${JSON.stringify({ type: 'error', error: errorMsg })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'stream_end' })}\n\n`);
    res.end();
});

// ── POST /api/compare ────────────────────────────────────────────
// Evaluates all models sequentially. Streams results via SSE.
// Body: { prompt: string, systemPrompt?: string, modelIds?: string[] }
app.post('/api/compare', async (req, res) => {
    const { prompt, systemPrompt, modelIds } = req.body;

    if (!prompt) {
        res.status(400).json({ error: 'prompt is required' });
        return;
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    let models;
    try {
        const allModels = getOllamaModels();
        models = modelIds
            ? allModels.filter((m) => modelIds.includes(m.id))
            : allModels;
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        res.write(`data: ${JSON.stringify({ type: 'error', error: msg })}\n\n`);
        res.end();
        return;
    }

    res.write(`data: ${JSON.stringify({ type: 'compare_start', modelCount: models.length })}\n\n`);

    for (const model of models) {
        if (res.closed) break;

        const context: Context = {
            systemPrompt: systemPrompt || 'You are a helpful AI assistant.',
            messages: [
                { role: 'user' as const, content: prompt, timestamp: Date.now() },
            ],
        };

        res.write(`data: ${JSON.stringify({ type: 'model_start', modelId: model.id })}\n\n`);

        const startTime = performance.now();
        let firstTokenTime: number | null = null;
        let fullOutput = '';

        try {
            const options: SimpleStreamOptions = { apiKey: 'ollama' };
            const eventStream = streamSimple(model, context, options);

            for await (const event of eventStream) {
                if (res.closed) break;

                switch (event.type) {
                    case 'text_delta': {
                        if (firstTokenTime === null) {
                            firstTokenTime = performance.now();
                        }
                        fullOutput += event.delta;
                        res.write(`data: ${JSON.stringify({ type: 'text_delta', modelId: model.id, delta: event.delta })}\n\n`);
                        break;
                    }

                    case 'done': {
                        const endTime = performance.now();
                        const totalLatencyMs = Math.round(endTime - startTime);
                        const ttfbMs = firstTokenTime ? Math.round(firstTokenTime - startTime) : totalLatencyMs;
                        const usage = event.message.usage;
                        const outputTokens = usage?.output || 0;
                        const inputTokens = usage?.input || 0;
                        const totalTokens = usage?.totalTokens || inputTokens + outputTokens;
                        const tps = computeTokensPerSecond(outputTokens, totalLatencyMs);
                        console.log(chalk.green(`  ✓ [${model.id}] done — ${totalTokens} tokens, ${totalLatencyMs}ms`));

                        res.write(`data: ${JSON.stringify({
                            type: 'model_done',
                            modelId: model.id,
                            output: fullOutput,
                            metrics: {
                                totalTokens,
                                inputTokens,
                                outputTokens,
                                cost: usage?.cost?.total ?? 0,
                                timeToFirstTokenMs: ttfbMs,
                                totalLatencyMs,
                                tokensPerSecond: Math.round(tps * 10) / 10,
                            },
                        })}\n\n`);
                        break;
                    }

                    case 'error': {
                        const errorMsg = event.error?.errorMessage || 'Unknown error';
                        console.log(chalk.red(`  ✗ [${model.id}] error — ${errorMsg}`));
                        res.write(`data: ${JSON.stringify({ type: 'model_error', modelId: model.id, error: errorMsg })}\n\n`);
                        break;
                    }
                }
            }
        } catch (error: unknown) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            res.write(`data: ${JSON.stringify({ type: 'model_error', modelId: model.id, error: errorMsg })}\n\n`);
        }
    }

    res.write(`data: ${JSON.stringify({ type: 'compare_end' })}\n\n`);
    res.end();
});

// ── Start server ─────────────────────────────────────────────────
app.listen(PORT, () => {
    console.log(chalk.cyan.bold(`
╔══════════════════════════════════════════════════╗
║                                                  ║
║   ⚡  llm-eval  —  Web UI                        ║
║                                                  ║
║   Powered by @mariozechner/pi-ai                 ║
║                                                  ║
╚══════════════════════════════════════════════════╝
`));
    console.log(chalk.green(`  🌐 Server running at ${chalk.bold(`http://localhost:${PORT}`)}`));

    try {
        const models = getOllamaModels();
        console.log(chalk.green(`  📦 Detected ${models.length} Ollama model${models.length > 1 ? 's' : ''}:`));
        models.forEach((m) => console.log(chalk.white(`     • ${m.id}`)));
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        console.log(chalk.red(`  ✗ ${msg}`));
    }
    console.log();
});

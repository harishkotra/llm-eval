/**
 * app.js — Frontend logic for llm-eval web UI
 *
 * Handles model detection, prompt submission, SSE streaming,
 * and metrics table rendering.
 */

// ── State ──────────────────────────────────────────────────
const state = {
    models: [],
    selectedModels: new Set(),
    activeModel: null,
    isStreaming: false,
    results: [],
};

// Raw text buffers for each model during streaming (modelId → string)
const streamBuffers = new Map();

// ── Markdown config ────────────────────────────────────────
marked.setOptions({
    breaks: true,
    gfm: true,
    highlight: function (code, lang) {
        if (lang && hljs.getLanguage(lang)) {
            try {
                return hljs.highlight(code, { language: lang }).value;
            } catch (_) { /* fall through */ }
        }
        return hljs.highlightAuto(code).value;
    },
});

// ── DOM References ─────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const modelChips = $('model-chips');
const promptInput = $('prompt-input');
const systemPromptInput = $('system-prompt-input');
const customSystemToggle = $('custom-system-toggle');
const evaluateBtn = $('evaluate-btn');
const compareBtn = $('compare-btn');
const refreshBtn = $('refresh-btn');
const outputSection = $('output-section');
const outputGrid = $('output-grid');
const streamingIndicator = $('streaming-indicator');
const metricsSection = $('metrics-section');
const metricsBody = $('metrics-body');
const modelCountBadge = $('model-count-badge');

// ── Initialize ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadModels();
    setupEventListeners();
});

function setupEventListeners() {
    refreshBtn.addEventListener('click', loadModels);
    evaluateBtn.addEventListener('click', handleEvaluate);
    compareBtn.addEventListener('click', handleCompare);

    promptInput.addEventListener('input', updateButtonStates);
    promptInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (state.activeModel && promptInput.value.trim()) {
                handleEvaluate();
            }
        }
    });

    customSystemToggle.addEventListener('change', (e) => {
        systemPromptInput.classList.toggle('hidden', !e.target.checked);
    });

    // Sample prompt chips
    document.querySelectorAll('.sample-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            promptInput.value = chip.dataset.prompt;
            promptInput.dispatchEvent(new Event('input'));
            promptInput.focus();
        });
    });
}

// ── Load Models ────────────────────────────────────────────
async function loadModels() {
    modelChips.innerHTML = '<div class="loading-placeholder">Detecting Ollama models...</div>';

    try {
        const res = await fetch('/api/models');
        const data = await res.json();

        if (data.error) {
            modelChips.innerHTML = `<div class="loading-placeholder" style="color: var(--red)">✗ ${data.error}</div>`;
            return;
        }

        state.models = data.models;
        modelCountBadge.textContent = `${state.models.length} model${state.models.length !== 1 ? 's' : ''}`;
        renderModelChips();

        // Auto-select first model
        if (state.models.length > 0) {
            selectModel(state.models[0].id);
        }
    } catch (err) {
        modelChips.innerHTML = `<div class="loading-placeholder" style="color: var(--red)">✗ Failed to connect to server</div>`;
    }
}

// ── Render Model Chips ─────────────────────────────────────
function renderModelChips() {
    modelChips.innerHTML = state.models.map((m) => `
        <button class="model-chip ${state.activeModel === m.id ? 'active' : ''}" data-model="${m.id}">
            <span class="chip-dot"></span>
            ${m.id}
        </button>
    `).join('');

    modelChips.querySelectorAll('.model-chip').forEach((chip) => {
        chip.addEventListener('click', () => selectModel(chip.dataset.model));
    });
}

function selectModel(modelId) {
    state.activeModel = modelId;
    renderModelChips();
    updateButtonStates();
}

function updateButtonStates() {
    const hasPrompt = promptInput.value.trim().length > 0;
    evaluateBtn.disabled = !hasPrompt || !state.activeModel || state.isStreaming;
    compareBtn.disabled = !hasPrompt || state.models.length === 0 || state.isStreaming;
}

// ── Evaluate Single Model ──────────────────────────────────
async function handleEvaluate() {
    const prompt = promptInput.value.trim();
    if (!prompt || !state.activeModel) return;

    const systemPrompt = customSystemToggle.checked ? systemPromptInput.value.trim() : undefined;

    setStreaming(true);
    state.results = [];
    streamBuffers.clear();
    streamBuffers.set(state.activeModel, '');

    // Prepare output UI
    outputSection.classList.remove('hidden');
    outputGrid.classList.remove('multi');
    outputGrid.innerHTML = createOutputCard(state.activeModel);

    metricsSection.classList.add('hidden');

    const body = outputGrid.querySelector(`[data-model="${state.activeModel}"] .output-card-body`);
    const card = outputGrid.querySelector(`[data-model="${state.activeModel}"]`);
    const statusEl = card.querySelector('.output-card-status');

    body.classList.add('streaming-raw');
    setCardStatus(card, statusEl, 'streaming');

    try {
        const response = await fetch('/api/evaluate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ modelId: state.activeModel, prompt, systemPrompt }),
        });

        await consumeSSEStream(response.body, {
            onTextDelta: (delta) => {
                streamBuffers.set(state.activeModel, (streamBuffers.get(state.activeModel) || '') + delta);
                body.textContent = streamBuffers.get(state.activeModel);
                body.scrollTop = body.scrollHeight;
            },
            onDone: (data) => {
                state.results.push({ modelId: data.modelId || state.activeModel, metrics: data.metrics });
                setCardStatus(card, statusEl, 'done');
                renderCardMetrics(card, data.metrics);
                renderMarkdown(body, streamBuffers.get(state.activeModel) || '');
            },
            onError: (error) => {
                body.textContent += `\n\n❌ Error: ${error}`;
                setCardStatus(card, statusEl, 'error');
            },
        });
    } catch (err) {
        body.textContent = `Connection error: ${err.message}`;
        setCardStatus(card, statusEl, 'error');
    }

    setStreaming(false);
    if (state.results.length > 0) showMetricsTable();
}

// ── Compare All Models ─────────────────────────────────────
async function handleCompare() {
    const prompt = promptInput.value.trim();
    if (!prompt || state.models.length === 0) return;

    const systemPrompt = customSystemToggle.checked ? systemPromptInput.value.trim() : undefined;

    setStreaming(true);
    state.results = [];
    streamBuffers.clear();
    state.models.forEach((m) => streamBuffers.set(m.id, ''));

    // Prepare output UI
    outputSection.classList.remove('hidden');
    outputGrid.classList.toggle('multi', state.models.length > 1);
    outputGrid.innerHTML = state.models.map((m) => createOutputCard(m.id)).join('');
    metricsSection.classList.add('hidden');

    // Add streaming-raw class to all card bodies
    outputGrid.querySelectorAll('.output-card-body').forEach((b) => b.classList.add('streaming-raw'));

    try {
        const response = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt, systemPrompt }),
        });

        let currentModelId = null;

        await consumeSSEStream(response.body, {
            onModelStart: (modelId) => {
                currentModelId = modelId;
                const card = outputGrid.querySelector(`[data-model="${modelId}"]`);
                const statusEl = card?.querySelector('.output-card-status');
                if (card) setCardStatus(card, statusEl, 'streaming');
            },
            onTextDelta: (delta, modelId) => {
                const id = modelId || currentModelId;
                const body = outputGrid.querySelector(`[data-model="${id}"] .output-card-body`);
                if (body) {
                    streamBuffers.set(id, (streamBuffers.get(id) || '') + delta);
                    body.textContent = streamBuffers.get(id);
                    body.scrollTop = body.scrollHeight;
                }
            },
            onModelDone: (data) => {
                const card = outputGrid.querySelector(`[data-model="${data.modelId}"]`);
                const statusEl = card?.querySelector('.output-card-status');
                const body = card?.querySelector('.output-card-body');
                if (card) {
                    setCardStatus(card, statusEl, 'done');
                    renderCardMetrics(card, data.metrics);
                }
                if (body) {
                    renderMarkdown(body, streamBuffers.get(data.modelId) || '');
                }
                state.results.push({ modelId: data.modelId, metrics: data.metrics });
            },
            onModelError: (modelId, error) => {
                const card = outputGrid.querySelector(`[data-model="${modelId}"]`);
                const statusEl = card?.querySelector('.output-card-status');
                const body = card?.querySelector('.output-card-body');
                if (card) setCardStatus(card, statusEl, 'error');
                if (body) body.textContent += `\n❌ Error: ${error}`;
                state.results.push({ modelId, metrics: null, error });
            },
            onError: (error) => {
                console.error('Stream error:', error);
            },
        });
    } catch (err) {
        console.error('Compare failed:', err);
    }

    setStreaming(false);
    if (state.results.length > 0) showMetricsTable();
}

// ── SSE Stream Consumer ────────────────────────────────────
async function consumeSSEStream(body, handlers) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;

            try {
                const data = JSON.parse(jsonStr);

                switch (data.type) {
                    case 'text_delta':
                        handlers.onTextDelta?.(data.delta, data.modelId);
                        break;
                    case 'done':
                        handlers.onDone?.(data);
                        break;
                    case 'error':
                        handlers.onError?.(data.error);
                        break;
                    case 'model_start':
                        handlers.onModelStart?.(data.modelId);
                        break;
                    case 'model_done':
                        handlers.onModelDone?.(data);
                        break;
                    case 'model_error':
                        handlers.onModelError?.(data.modelId, data.error);
                        break;
                    case 'stream_end':
                    case 'compare_end':
                        break;
                }
            } catch (e) {
                // Skip malformed events
            }
        }
    }
}

// ── UI Helpers ─────────────────────────────────────────────
function createOutputCard(modelId) {
    return `
        <div class="output-card" data-model="${modelId}">
            <div class="output-card-header">
                <span class="output-card-model">${modelId}</span>
                <span class="output-card-status waiting">Waiting</span>
            </div>
            <div class="output-card-body cursor-blink"></div>
        </div>
    `;
}

function setCardStatus(card, statusEl, status) {
    card.className = `output-card ${status}`;
    statusEl.className = `output-card-status ${status}`;

    const body = card.querySelector('.output-card-body');

    switch (status) {
        case 'streaming':
            statusEl.textContent = '● Streaming';
            body.classList.add('cursor-blink');
            break;
        case 'done':
            statusEl.textContent = '✓ Done';
            body.classList.remove('cursor-blink');
            break;
        case 'error':
            statusEl.textContent = '✗ Error';
            body.classList.remove('cursor-blink');
            break;
        case 'waiting':
            statusEl.textContent = 'Waiting';
            break;
    }
}

function renderCardMetrics(card, metrics) {
    if (!metrics) return;

    const existing = card.querySelector('.output-card-metrics');
    if (existing) existing.remove();

    const metricsEl = document.createElement('div');
    metricsEl.className = 'output-card-metrics';
    metricsEl.innerHTML = `
        <div class="metric-item">Tokens: <span class="metric-value">${metrics.totalTokens}</span></div>
        <div class="metric-item">Latency: <span class="metric-value">${metrics.totalLatencyMs}ms</span></div>
        <div class="metric-item">TTFB: <span class="metric-value">${metrics.timeToFirstTokenMs}ms</span></div>
        <div class="metric-item">TPS: <span class="metric-value">${metrics.tokensPerSecond}</span></div>
        <div class="metric-item">Cost: <span class="metric-value">${metrics.cost > 0 ? `$${metrics.cost.toFixed(6)}` : '$0.00'}</span></div>
    `;
    card.appendChild(metricsEl);
}

function setStreaming(streaming) {
    state.isStreaming = streaming;
    streamingIndicator.classList.toggle('hidden', !streaming);
    updateButtonStates();
}

/**
 * Render raw markdown text into a card body as styled HTML.
 * Uses marked.js for parsing and highlight.js for code syntax highlighting.
 */
function renderMarkdown(bodyEl, rawText) {
    bodyEl.classList.remove('streaming-raw');
    bodyEl.classList.add('markdown-body');
    bodyEl.innerHTML = marked.parse(rawText);
    // Apply highlight.js to any code blocks that marked didn't catch
    bodyEl.querySelectorAll('pre code').forEach((block) => {
        hljs.highlightElement(block);
    });
    bodyEl.scrollTop = bodyEl.scrollHeight;
}

// ── Metrics Table ──────────────────────────────────────────
function showMetricsTable() {
    const validResults = state.results.filter((r) => r.metrics);
    if (validResults.length === 0) return;

    metricsSection.classList.remove('hidden');

    // Find bests
    const fastest = findBestMetric(validResults, 'totalLatencyMs', 'min');
    const highestTPS = findBestMetric(validResults, 'tokensPerSecond', 'max');
    const lowestTTFB = findBestMetric(validResults, 'timeToFirstTokenMs', 'min');

    metricsBody.innerHTML = state.results.map((r) => {
        if (!r.metrics) {
            return `<tr>
                <td class="model-cell">${r.modelId}</td>
                <td class="error-cell" colspan="7">${r.error || 'Failed'}</td>
            </tr>`;
        }

        const m = r.metrics;
        const isFastest = r.modelId === fastest;
        const isBestTPS = r.modelId === highestTPS;
        const isBestTTFB = r.modelId === lowestTTFB;

        return `<tr>
            <td class="model-cell">${isFastest ? '⚡ ' : ''}${r.modelId}</td>
            <td>${m.inputTokens}</td>
            <td>${m.outputTokens}</td>
            <td>${m.totalTokens}</td>
            <td class="${isFastest ? 'best' : ''}">${m.totalLatencyMs}ms</td>
            <td class="${isBestTTFB ? 'best' : ''}">${m.timeToFirstTokenMs}ms</td>
            <td class="${isBestTPS ? 'best-tps' : ''}">${m.tokensPerSecond}</td>
            <td>${m.cost > 0 ? `$${m.cost.toFixed(6)}` : '$0.00'}</td>
        </tr>`;
    }).join('');
}

function findBestMetric(results, key, mode) {
    const valid = results.filter((r) => r.metrics && r.metrics[key] > 0);
    if (valid.length === 0) return null;
    const best = valid.reduce((a, b) => {
        return mode === 'max'
            ? (a.metrics[key] > b.metrics[key] ? a : b)
            : (a.metrics[key] < b.metrics[key] ? a : b);
    });
    return best.modelId;
}

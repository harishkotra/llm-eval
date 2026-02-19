# llm-eval

### Multi-Model Evaluator for Ollama

**Compare any locally-installed Ollama model side-by-side — with real-time streaming, performance metrics, and a stunning web UI.**

[![Node.js](https://img.shields.io/badge/Node.js-≥20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![pi-ai](https://img.shields.io/badge/Powered%20by-pi--ai-6366f1)](https://www.npmjs.com/package/@mariozechner/pi-ai)
[![Ollama](https://img.shields.io/badge/Backend-Ollama-000000?logo=ollama)](https://ollama.ai)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

<img width="1693" height="1560" alt="screencapture-localhost-3456-2026-02-19-19_32_31" src="https://github.com/user-attachments/assets/3919cbd5-4797-456f-90a2-0c8da81e6c62" />
<img width="1693" height="1214" alt="screencapture-localhost-3456-2026-02-19-19_31_18" src="https://github.com/user-attachments/assets/22418391-d04f-4cfe-96dd-46116456fa2e" />
<img width="1693" height="1560" alt="screencapture-localhost-3456-2026-02-19-19_28_24" src="https://github.com/user-attachments/assets/feb9717a-2e07-44b7-81cd-7eef332f18ad" />

---

*Which local LLM is fastest for your workload? Which gives the best output? Stop guessing — measure.*

## What is llm-eval?

**llm-eval** is a developer tool for evaluating and comparing locally-running [Ollama](https://ollama.ai) models. It auto-detects every model you have pulled, lets you fire the same prompt at all of them simultaneously, and gives you hard numbers: **tokens per second, latency, TTFB, token counts, and cost**.

It ships with **two interfaces**:

| Interface | Best For |
|-----------|----------|
| **Interactive CLI** | Quick terminal evaluations, scripting, CI pipelines |
| **Web UI** | Visual comparison, markdown-rendered output, sharing results |

## ✨ Features

- **Auto-detect models** — Discovers all locally installed Ollama models automatically
- **Real-time streaming** — Watch tokens arrive via SSE, no polling
- **Performance metrics** — Tokens/sec, latency, TTFB, input/output tokens, cost
- **Best-model highlighting** — Automatically highlights the winner in each metric
- **Markdown rendering** — Code blocks with syntax highlighting, tables, lists, blockquotes
- **Sample prompts** — 8 curated prompts to test code generation, tables, creative writing, and more
- **Sequential & concurrent** — Evaluate models one-by-one or all at once
- **Conversation memory** — CLI maintains per-model conversation history
- **Export to JSON** — Save evaluation results for downstream analysis
- **Premium dark UI** — Glassmorphism, micro-animations, fully responsive

## 🚀 Quick Start

### Prerequisites

1. **Node.js ≥ 20** — [Download](https://nodejs.org/)
2. **Ollama** — [Install](https://ollama.ai)
3. **At least one model pulled:**
   ```bash
   ollama pull llama3.2
   ollama pull qwen3:4b          # optional, for comparison
   ollama pull gemma3:4b          # optional, for comparison
   ```

### Install & Run

```bash
# Clone the repo
git clone https://github.com/harishkotra/llm-eval.git
cd llm-eval

# Install dependencies
npm install

# Launch the Web UI (recommended)
npm run server
# → Open http://localhost:3000

# Or launch the CLI
npm start
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT`   | `3000`  | Web server port |

```bash
# Run on a custom port
PORT=8080 npm run server
```

## 🏗️ Architecture

### High-Level Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        llm-eval                             │
│                                                             │
│  ┌─────────────┐    ┌──────────────┐    ┌───────────────┐   │
│  │  CLI (REPL)  │    │  Web Server  │    │  Web Frontend │   │
│  │  index.ts    │    │  server.ts   │    │  public/      │   │
│  │  session.ts  │    │  Express +   │    │  HTML/CSS/JS  │   │
│  │             │    │  SSE         │    │  marked.js    │   │
│  └──────┬──────┘    └──────┬───────┘    └───────────────┘   │
│         │                  │                                 │
│         └────────┬─────────┘                                │
│                  ▼                                          │
│  ┌──────────────────────────────┐                           │
│  │      Evaluation Engine       │                           │
│  │  evaluator.ts  metrics.ts    │                           │
│  │  table.ts      types.ts      │                           │
│  └──────────────┬───────────────┘                           │
│                 ▼                                           │
│  ┌──────────────────────────────┐                           │
│  │     Model Discovery          │                           │
│  │  models.ts                   │                           │
│  │  `ollama list` → pi-ai Model │                           │
│  └──────────────┬───────────────┘                           │
│                 ▼                                           │
│  ┌──────────────────────────────┐                           │
│  │    @mariozechner/pi-ai       │                           │
│  │  streamSimple() → SSE events │                           │
│  └──────────────┬───────────────┘                           │
│                 ▼                                           │
│  ┌──────────────────────────────┐                           │
│  │     Ollama (localhost)       │                           │
│  │  OpenAI-compatible /v1 API   │                           │
│  └──────────────────────────────┘                           │
└─────────────────────────────────────────────────────────────┘
```

### Data Flow — Web UI Streaming

```
Browser                    Express Server              Ollama
  │                             │                        │
  │  POST /api/evaluate         │                        │
  │  { modelId, prompt }        │                        │
  │ ──────────────────────────► │                        │
  │                             │  streamSimple(model,   │
  │                             │    context, options)    │
  │                             │ ─────────────────────► │
  │                             │                        │
  │  SSE: text_delta            │  ◄── text_delta ────── │
  │ ◄────────────────────────── │                        │
  │  SSE: text_delta            │  ◄── text_delta ────── │
  │ ◄────────────────────────── │                        │
  │  ...                        │  ...                   │
  │                             │                        │
  │  SSE: done { metrics }      │  ◄── done ──────────── │
  │ ◄────────────────────────── │                        │
  │                             │                        │
  │  [marked.parse() renders    │                        │
  │   markdown + hljs syntax    │                        │
  │   highlighting]             │                        │
```

### Project Structure

```
llm-eval/
├── src/                          # TypeScript source
│   ├── index.ts                  # CLI entry point — banner + model detection
│   ├── session.ts                # Interactive REPL — commands, history, context
│   ├── server.ts                 # Express API — REST + SSE endpoints
│   ├── evaluator.ts              # Core engine — streaming evaluation via pi-ai
│   ├── models.ts                 # Model discovery — `ollama list` → pi-ai Model
│   ├── metrics.ts                # Math — TPS, Jaccard similarity, best-finder
│   ├── table.ts                  # CLI table renderer — color-coded comparisons
│   └── types.ts                  # Type definitions — EvaluationResult, SessionState
├── public/                       # Web frontend (static)
│   ├── index.html                # Page structure + sample prompt chips
│   ├── style.css                 # Premium dark theme + markdown prose styles
│   └── app.js                    # SSE consumer, UI state, markdown rendering
├── package.json
└── tsconfig.json
```

### Module Responsibilities

| Module | Role |
|--------|------|
| **`models.ts`** | Executes `ollama list`, parses output, creates `pi-ai` Model objects with OpenAI-compatible config |
| **`evaluator.ts`** | Calls `streamSimple()` from pi-ai, captures timing (TTFB, latency), accumulates output, returns `EvaluationResult` |
| **`metrics.ts`** | Computes tokens/sec, Jaccard word-overlap similarity between outputs, finds best model per metric |
| **`types.ts`** | Core interfaces: `EvaluationResult`, `SessionState`, `EvalMode`, re-exports pi-ai types |
| **`session.ts`** | CLI REPL loop with commands: `/switch`, `/compare`, `/export`, `/history`, `/reason`, `/system`, `/help` |
| **`table.ts`** | Renders `cli-table3` comparison tables with color-coded best-performers |
| **`server.ts`** | Express server with `GET /api/models`, `POST /api/evaluate` (SSE), `POST /api/compare` (SSE) |
| **`app.js`** | Frontend: model chips, SSE stream consumption, live text rendering, markdown parsing via `marked.js` + `highlight.js` |

## 🔌 API Endpoints

The web server exposes three endpoints:

### `GET /api/models`
Returns all detected Ollama models.

```json
{
  "models": [
    { "id": "llama3.2:latest", "name": "llama3.2:latest", "provider": "ollama" }
  ]
}
```

### `POST /api/evaluate`
Evaluates a single model. **Returns an SSE stream.**

```json
// Request body
{ "modelId": "llama3.2:latest", "prompt": "Explain TCP", "systemPrompt": "Be concise." }
```

SSE events:
```
data: {"type":"text_delta","delta":"TCP is..."}
data: {"type":"done","modelId":"llama3.2:latest","metrics":{...}}
data: {"type":"stream_end"}
```

### `POST /api/compare`
Evaluates all models sequentially. **Returns an SSE stream** with per-model events.

```json
// Request body
{ "prompt": "Explain TCP" }
```

## 🖥️ CLI Commands

The interactive CLI supports these commands:

| Command | Description |
|---------|-------------|
| `/switch` | Interactive model picker |
| `/compare` | Evaluate all models with same prompt |
| `/models` | List detected models |
| `/export` | Save last results to JSON |
| `/history` | Show conversation history |
| `/system` | Change system prompt |
| `/reason` | Set reasoning level (low, medium, high) |
| `/clear` | Reset conversation |
| `/help` | Show commands |
| `/quit` | Exit |

## 🛠️ Tech Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **LLM Abstraction** | [`@mariozechner/pi-ai`](https://www.npmjs.com/package/@mariozechner/pi-ai) | Provider-agnostic streaming, unified API across 20+ LLM providers |
| **LLM Runtime** | [Ollama](https://ollama.ai) | Free local inference, OpenAI-compatible API |
| **Server** | [Express 5](https://expressjs.com/) | Lightweight, SSE support, static file serving |
| **Language** | TypeScript 5.9 | Type safety, modern ES modules |
| **CLI** | [@inquirer/prompts](https://www.npmjs.com/package/@inquirer/prompts), [chalk](https://www.npmjs.com/package/chalk), [cli-table3](https://www.npmjs.com/package/cli-table3) | Beautiful terminal UI |
| **Markdown** | [marked.js](https://marked.js.org/) | Fast GFM-compliant parser |
| **Syntax Highlighting** | [highlight.js](https://highlightjs.org/) | 190+ languages, GitHub Dark theme |

## Enhancement Ideas

Here are some ideas for contributors and hackers to take this project further:

### High Impact
- **Prompt library** — Save/load curated prompt suites for regression testing models across versions
- **Chart visualizations** — Add bar/radar charts (Chart.js or D3) for TPS, latency, and token usage comparisons
- **Output diff view** — Side-by-side diff of model outputs to spot differences in reasoning
- **Cloud provider support** — pi-ai supports 20+ providers (OpenAI, Anthropic, Google, Groq, etc.) — add a provider selector
- **Persistent history** — Store evaluation results in SQLite or JSON files for longitudinal tracking

### Advanced
- **Automated scoring** — Use a judge model (GPT-4, Claude) to score and rank outputs automatically
- **Batch evaluation** — Upload a CSV of prompts, run them all, and export a comparison report
- **A/B testing mode** — Blind comparison where the evaluator doesn't know which model produced which output
- **Streaming latency graph** — Real-time chart showing token arrival rate over time
- **Model parameter tuning** — UI controls for temperature, top_p, max_tokens, and system prompt per model

### UI / UX
- **Export to PDF/Markdown** — One-click export of comparison results
- **Shareable links** — Generate a permalink to share evaluation results
- **Dark/light theme toggle** — Currently dark-only
- **Mobile-responsive improvements** — Touch-friendly model selection and scrolling
- **Keyboard shortcuts** — Quick-evaluate with Cmd+Enter, switch models with arrow keys

### DevOps
- **Docker Compose** — Single `docker compose up` for Ollama + llm-eval
- **CI integration** — GitHub Action that runs llm-eval against a prompt suite on every PR
- **Prometheus metrics** — Expose `/metrics` endpoint for monitoring evaluation performance
- **WebSocket upgrade** — Replace SSE with WebSockets for bidirectional communication

## 🙏 Acknowledgements

### [pi-ai](https://www.npmjs.com/package/@mariozechner/pi-ai) by [Mario Zechner](https://github.com/badlogic)

This project is powered by **`@mariozechner/pi-ai`** — a brilliant, provider-agnostic TypeScript library for interacting with LLMs. It provides:

- **Unified API** across 20+ LLM providers (OpenAI, Anthropic, Google, Ollama, Groq, and more)
- **Streaming support** via async iterators — the backbone of llm-eval's real-time output
- **Token tracking and cost estimation** built right into the streaming events
- **Zero-config Ollama support** through the OpenAI-compatible completions API

If you're building anything with LLMs in TypeScript, `pi-ai` is the abstraction layer you didn't know you needed. ⭐ [Star the repo](https://github.com/badlogic/pi-ai)!

### [Ollama](https://ollama.ai)

For making local LLM inference dead simple. Pull a model, run it, and you have an OpenAI-compatible API on `localhost:11434`. No GPU setup headaches, no cloud costs.

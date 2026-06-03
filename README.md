# Orchestration Process Architecture for Massive Multi-Agent Systems in Automated Software Development
## (สถาปัตยกรรมกระบวนการจัดออเคสเตรชันสำหรับเอเจนต์ปัญญาประดิษฐ์ขนาดมหึมาในการพัฒนาซอฟต์แวร์อัตโนมัติ)

This repository contains the official implementation of the **Massive Multi-Agent Software Factory** orchestrator. The framework is designed to orchestrate, execute, verify, and semantically merge contributions from a massive number of concurrent AI Agents (scalable up to 1,000 agents) working in parallel to develop complex systems under zero-trust conditions.

---

## 🏗️ Architectural Overview (สถาปัตยกรรมระบบ)

The orchestration engine is structured around **5 Core Pillars** to ensure security, stability, code integrity, and performance:

```
                  +-----------------------------------+
                  |      User SRS Specification       |
                  +-----------------------------------+
                                    |
                                    v (Fan-Out Dispatcher)
                  +-----------------------------------+
                  |       BullMQ Queue & Redis        |
                  +-----------------------------------+
                   /        |         |             \  (Parallel Tasks)
                  v         v         v             v
             [Agent 1]  [Agent 2]  [Agent 3] ... [Agent N]
                  \         |         |             /  (Generate Code)
                   v        v         v             v
                  +-----------------------------------+
                  |    Zero-Trust Docker Sandbox      |
                  +-----------------------------------+
                                    | (Isolated Transpile & Test)
                                    v
                  +-----------------------------------+
                  |    AST-Based Semantic Merger      |
                  +-----------------------------------+
                                    | (Logical Branch & Conflict Merge)
                                    v
                  +-----------------------------------+
                  |   Global Evaluator (LLM Judge)    |
                  +-----------------------------------+
                                    | (CWE Security & Functional Audit)
                                    v
                  +-----------------------------------+
                  |    Postgres Telemetry & Report    |
                  +-----------------------------------+
```

### The 5 Architectural Pillars:
1. **Fan-Out Dispatcher & Queue Pipeline:** Manages execution queues using **BullMQ** and **Redis** to run up to 1,000 sub-agent tasks concurrently with rate-limiting, concurrency controls, and failure retries.
2. **Zero-Trust Docker Sandbox:** Executes and validates agent-generated TypeScript files inside offline (`NetworkMode: 'none'`), resource-capped (128MB RAM, 1 CPU Core) Docker containers to prevent SSRF/RCE.
3. **AST-Based Semantic Merger:** Parses transpiled TypeScript files into Abstract Syntax Trees (AST) using the TS Compiler API. Overlapping code declarations and logical conflicts are resolved using LLM conflict-merging before compiling the unified system.
4. **Global Evaluator (LLM-as-a-Judge):** Runs a macro-level evaluation of the final merged codebase to audit functional correctness, logical bugs, maintainability score, and security issues (CWE analysis).
5. **Telemetry & Statistical Analysis:** Persists real-time agent execution metadata, retries, and token cost details in **PostgreSQL** to output metrics, latency distributions, and cost telemetry curves.

---

## 🛠️ Technology Stack (เทคโนโลยีที่ใช้)

* **Core Runtime:** Node.js (v20+), TypeScript (v5.x)
* **Message Queue & Cache:** BullMQ, Redis (v7.x)
* **Database & Telemetry:** PostgreSQL (v15+)
* **Virtualization & Sandbox:** Docker API (Dockerode)
* **Inference Backend:** OpenRouter API or Local Ollama API (e.g., Gemma 4, Gemma 3)

---

## 🚀 Getting Started (วิธีการใช้งานและการรันระบบ)

### 1. Prerequisites (สิ่งที่ต้องเตรียม)
Ensure you have the following running on your local machine or WSL environment:
* Docker Daemon listening on port `2375` (or local Docker Desktop)
* Redis Server listening on port `6379`
* PostgreSQL Database listening on port `5432`
* [Ollama](https://ollama.com/) (if running models locally)

### 2. Installation (การติดตั้ง)
Clone the repository and install dependencies:
```bash
git clone <repository-url>
cd research
npm install
```

### 3. Environment Variables Configuration (การตั้งค่า .env)
Create a `.env` file in the root directory:
```env
DATABASE_URL=postgresql://postgres:password@localhost:5432/agent_research
OPENROUTER_API_KEY=your_openrouter_api_key_here

# Local LLM configuration (Ollama)
LOCAL_LLM_URL=http://127.0.0.1:11434/v1
LOCAL_LLM_MODEL=gemma4
```

### 4. Database Initialization (การเตรียมฐานข้อมูล)
Run the script to initialize Postgres tracking tables:
```bash
npx ts-node src/database/init-db.ts
```

### 5. Running the Pipeline Simulation (การสั่งรันสายพานจำลอง)
Execute a pipeline run with a custom Project ID and scale parameters (e.g., 5 agents):
```bash
npx ts-node src/run.ts <PROJECT_ID> <NUMBER_OF_AGENTS>
# Example:
npx ts-node src/run.ts rbac_audit_run 5
```

---

## 📊 Telemetry and Outputs (ผลลัพธ์และรายงานสถิติ)

After completing a simulation run, the system automatically writes outputs to the following folders:
* **`src/generated/final_merged_system.ts`**: The final resolved and compiled code representing the unified system.
* **`reports/global_evaluator_report.md`**: Markdown report generated by the LLM Judge scoring correctness, security, and integration.
* **`reports/telemetry_report_<PROJECT_ID>.md`**: Academic-ready metrics summary detailing token usages, execution durations, status matrices, and average costs.

---

## 📄 License (สัญญาอนุญาต)
This project is licensed under the Apache 2.0 License - see the LICENSE file for details.

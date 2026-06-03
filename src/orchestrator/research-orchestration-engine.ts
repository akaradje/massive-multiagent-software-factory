// src/orchestrator/research-orchestration-engine.ts
import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { Pool } from 'pg';
import OpenAI from 'openai';
import { Langfuse } from 'langfuse';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { DockerSandbox } from '../sandbox/docker-sandbox';

dotenv.config();

// 1. เชื่อมต่อระบบโครงสร้างพื้นฐาน (Infrastructure Backends)
const redisConnection = new IORedis({ host: '127.0.0.1', port: 6379, maxRetriesPerRequest: null });
const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });

const openrouter = new OpenAI({
  baseURL: process.env.LOCAL_LLM_URL || 'http://127.0.0.1:11434/v1',
  apiKey: 'ollama',
});

const langfuse = process.env.LANGFUSE_PUBLIC_KEY ? new Langfuse() : null;
export const agentJobQueue = new Queue('agent-production-line', { connection: redisConnection as any });

// =========================================================================
// 🚀 ฟังก์ชันการกระจายงานขนาดใหญ่ (Fan-out Dispatcher)
// =========================================================================
export async function dispatchMassiveTasks(projectId: string, srsRequirement: string, totalSubTasks: number) {
  console.log(`\n⚡ [Research Engine] เริ่มต้นขบวนการ Fan-out กระจายงานจำนวน ${totalSubTasks} Tasks...`);
  const client = await pgPool.connect();
  
  try {
    await client.query('BEGIN');
    for (let i = 1; i <= totalSubTasks; i++) {
      const taskId = `task_${projectId}_part_${i}`;
      const branchName = `refs/heads/agent-branch-${taskId}`;
      const fileName = `src/generated/module_component_${i}.ts`;
      const taskPayload = {
        jobId: taskId,
        projectId: projectId,
        fileName: fileName,
        requirement: `Implement logic part ${i} of 100 based on specification: ${srsRequirement}. 
Include helper variables, exports, and functions necessary. Ensure it compiles cleanly as TypeScript.
Do NOT use any external npm dependencies (such as uuid, lodash, express, etc.). Write self-contained TypeScript, or use standard Node.js built-in modules (like crypto, path, fs) if absolutely necessary.`,
        modelConfig: { developer: process.env.LOCAL_LLM_MODEL || 'gemma4:12b' }
      };

      // บันทึกสถานะลง PostgreSQL
      await client.query(
        `INSERT INTO agent_task_state (task_id, project_id, current_status, git_branch_name) 
         VALUES ($1, $2, 'QUEUED', $3) ON CONFLICT (task_id) DO NOTHING`,
        [taskId, projectId, branchName]
      );

      // โยนงานเข้าคิว Redis
      await agentJobQueue.add(`execute_${taskId}`, taskPayload, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 }
      });
    }
    await client.query('COMMIT');
    console.log(`📦 [Research Engine] โยนงานลงสู่สายพานความเร็วสูงใน Redis Queue สำเร็จ!`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ [Research Engine] การกระจายงานล้มเหลว ทำการ Rollback:', error);
    throw error;
  } finally {
    client.release();
  }
}

// =========================================================================
// 🏭 สายพานมดงานประมวลผล (Worker Line)
// =========================================================================
const sandbox = new DockerSandbox();

export const factoryWorker = new Worker('agent-production-line', async (job: Job) => {
  const { jobId, projectId, requirement, modelConfig, fileName } = job.data;
  console.log(`\n👷 [Worker] กำลังเริ่มประมวลผลงาน: ${jobId}`);
  
  // เปิด Tracing บน Langfuse
  const trace = langfuse ? langfuse.trace({
    name: 'agent-isolated-generation-and-verify',
    metadata: { jobId, projectId, fileName }
  }) : null;

  try {
    await pgPool.query(
      `UPDATE agent_task_state SET current_status = 'DEVELOPING', last_trace_id = $1 WHERE task_id = $2`,
      [trace ? trace.id : 'no-trace', jobId]
    );

    // 1. ยิงคำสั่งเขียนโค้ดไปยัง OpenRouter
    const completion = await openrouter.chat.completions.create({
      model: modelConfig.developer,
      messages: [{ role: 'user', content: `${requirement}. Return ONLY TypeScript code, no conversational text, no markdown block wrappers.` }],
      temperature: 0.1
    });

    let code = completion.choices[0].message.content || '';
    
    // Clean up LLM response just in case they return code blocks
    code = code.replace(/```typescript/g, '').replace(/```javascript/g, '').replace(/```/g, '').trim();

    console.log(`✅ [Worker] ได้รับผลลัพธ์จาก OpenRouter สำหรับงาน: ${jobId}`);

    // 2. คำนวณต้นทุนสะสม Token จริงจาก Local Ollama (โมเดลรันบนเครื่อง: ฟรีไม่มีค่าใช้จ่าย)
    const estimatedCost = 0.00;

    // 3. บันทึกโค้ดลงไฟล์เพื่อรอทำ Semantic AST Merge
    const localFilePath = path.join(process.cwd(), fileName);
    const localFileDir = path.dirname(localFilePath);
    if (!fs.existsSync(localFileDir)) {
      fs.mkdirSync(localFileDir, { recursive: true });
    }
    fs.writeFileSync(localFilePath, code, 'utf-8');

    // 4. รันโค้ดตรวจสอบความปลอดภัยและตรรกะใน Zero-Trust Sandbox (Docker)
    console.log(`🧪 [Worker] เริ่มทดสอบรันโค้ดใน Docker Sandbox (Offline)...`);
    const sandboxRes = await sandbox.runCode(code, jobId);

    if (!sandboxRes.success) {
      console.error(`❌ [Worker] โค้ดผ่านการทดสอบใน Sandbox ล้มเหลว! Stderr: ${sandboxRes.stderr || sandboxRes.error}`);
      
      // ลบไฟล์ที่ไม่ผ่านออก (ครอบด้วย try-catch ป้องกัน Windows File Lock EBUSY)
      try {
        if (fs.existsSync(localFilePath)) {
          fs.unlinkSync(localFilePath);
        }
      } catch (_) {}

      await pgPool.query(
        `UPDATE agent_task_state 
         SET current_status = 'FAILED', iteration_count = iteration_count + 1, accumulated_token_cost = accumulated_token_cost + $1 
         WHERE task_id = $2`,
        [estimatedCost, jobId]
      );

      if (trace) trace.update({ output: { status: 'FAILED_SANDBOX', error: sandboxRes.stderr || sandboxRes.error, cost: estimatedCost } });
      throw new Error(`Sandbox verification failed: ${sandboxRes.stderr || sandboxRes.error}`);
    }

    console.log(`🔒 [Worker] โค้ดผ่านการทดสอบความปลอดภัยใน Sandbox สำเร็จ!`);

    // 5. ปิดจ็อบงานย่อยสำเร็จและสะสมต้นทุน
    await pgPool.query(
      `UPDATE agent_task_state 
       SET current_status = 'VERIFIED', accumulated_token_cost = accumulated_token_cost + $1 
       WHERE task_id = $2`,
      [estimatedCost, jobId]
    );

    if (trace) trace.update({ output: { status: 'SUCCESS_VERIFIED', cost: estimatedCost } });
    return { status: 'SUCCESS_VERIFIED', cost: estimatedCost };

  } catch (error: any) {
    console.error(`❌ [Worker] เกิดข้อผิดพลาดในงาน ${jobId}:`, error.message);
    if (trace) trace.update({ output: { status: 'FAILED', error: error.message } });
    throw error;
  }
}, { 
  connection: redisConnection as any, 
  concurrency: 20 // Concurrency ล็อกไว้ที่ 20
});

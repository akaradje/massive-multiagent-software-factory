// src/run.ts
import { dispatchMassiveTasks, agentJobQueue, factoryWorker } from './orchestrator/research-orchestration-engine';
import { ASTSemanticMerger } from './orchestrator/ast-merge';
import { GlobalEvaluator } from './orchestrator/global-evaluator';
import { generateTelemetryReport } from './telemetry/generate-telemetry-report';
import { Pool } from 'pg';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  console.log('⚡ [Production Run] เปิดสวิตช์เครื่องจักรการผลิตซอฟต์แวร์อัตโนมัติ (Massive Agent Scale)...');

  const projectId = process.argv[2] || `rbac_audit_system_${Date.now().toString().slice(-4)}`;
  const totalTasks = parseInt(process.argv[3] || '10', 10); // ตั้ง Default ไว้ที่ 10 สำหรับ Test Run ครบเครื่อง (ปรับเป็น 100 ภายหลังได้)
  const srsRequirement = "Design a decentralized micro-service for tracking secure law enforcement audit trails and logs with deep cryptographic integrity checks.";

  console.log(`📌 ข้อมูลโครงการวิจัย:`);
  console.log(`   - Project ID          : ${projectId}`);
  console.log(`   - Total Sub-Agents    : ${totalTasks} ตัว (ประมวลผลและทดสอบกล่องทรายขนาน)`);
  console.log(`   - Core Requirement    : "${srsRequirement}"`);
  console.log('---------------------------------------------------------------------------------');

  // 0. ทำการเคลียร์โฟลเดอร์รันโค้ดเก่าใน src/generated/
  const generatedDir = path.join(process.cwd(), 'src', 'generated');
  if (fs.existsSync(generatedDir)) {
    const files = fs.readdirSync(generatedDir);
    files.forEach(file => {
      if (file.endsWith('.ts') && !file.includes('final_merged')) {
        try {
          fs.unlinkSync(path.join(generatedDir, file));
        } catch (_) {}
      }
    });
  } else {
    fs.mkdirSync(generatedDir, { recursive: true });
  }

  const startTime = Date.now();

  // 1. สั่งแตกคิวงานแบบ Fan-out ลงระบบคิวความเร็วสูงบน Redis และ Postgres Matrix
  await dispatchMassiveTasks(projectId, srsRequirement, totalTasks);

  console.log(`\n⏳ [สายพานการผลิต] กำลังประมวลผลงานย่อยและตรวจสเตตัส Sandbox ผ่าน Docker API...`);
  console.log(`   (ระบบกำลังคุม Concurrency ไว้ที่สูงสุด 20 คอนเทนเนอร์พร้อมกันอย่างเสถียร)`);

  // สร้างลูปเช็คสถานะจากฐานข้อมูลและคิวงานจริง เรียลไทม์ทุก 5 วินาที
  let isDone = false;
  while (!isDone) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    
    try {
      // ตรวจสอบงานคงค้างในคิว Redis เฉพาะของโครงการปัจจุบัน
      const allJobs = await agentJobQueue.getJobs(['active', 'waiting', 'delayed']);
      const projectRemainingJobs = allJobs.filter(j => j.data?.projectId === projectId).length;

      const statusRes = await pgPool.query(
        `SELECT current_status, COUNT(*) as count, SUM(accumulated_token_cost) as total_cost
         FROM agent_task_state 
         WHERE project_id = $1 
         GROUP BY current_status`,
        [projectId]
      );

      console.log(`\n📈 [สถิติสภาวะปัจจุบัน - Real-time Status]`);
      console.log(`   - คิวงานตกค้างเฉพาะโครงการนี้ (Active Project Queue Remaining): ${projectRemainingJobs} งาน`);
      let verifiedCount = 0;
      let failedCount = 0;
      let totalCostAccumulated = 0;

      statusRes.rows.forEach(row => {
        console.log(`   - Status: [${row.current_status}] ➔ ปริมาณ: ${row.count} เอเจนต์`);
        totalCostAccumulated += parseFloat(row.total_cost || '0');
        if (row.current_status === 'VERIFIED') {
          verifiedCount = parseInt(row.count, 10);
        } else if (row.current_status === 'FAILED') {
          failedCount = parseInt(row.count, 10);
        }
      });
      console.log(`   💰 ต้นทุนงบประมาณ Token สะสมรวมในปัจจุบัน: $${totalCostAccumulated.toFixed(6)} USD`);

      // ถ้าไม่มีคิวงานเหลือค้างในโครงการนี้ แปลว่ารันครบหมดแล้ว (ไม่ว่าผลลัพธ์เป็นอย่างไร)
      if (projectRemainingJobs === 0) {
        isDone = true;
        console.log(`\n🎉 [สายพานการผลิตเสร็จสิ้น] คิวงานเฉพาะโครงการนี้ประมวลผลเสร็จแล้ว!`);
        console.log(`   - สรุปผล: ผ่านการยืนยัน (VERIFIED): ${verifiedCount} ตัว | ล้มเหลว (FAILED): ${failedCount} ตัว`);
      }
    } catch (err) {
      console.error('❌ ไม่สามารถอ่านตารางรายงานผลเรียลไทม์ได้:', err);
      break;
    }
  }

  // 2. เริ่มต้นขั้นตอน AST-Based Semantic Merge (Pillar 3)
  const merger = new ASTSemanticMerger();
  const mergedFilePath = path.join(process.cwd(), 'src', 'generated', 'final_merged_system.ts');
  
  try {
    await merger.mergeDirectory(generatedDir, mergedFilePath);
  } catch (mergeErr: any) {
    console.error('❌ [Merge Error] การผสานรวม AST ล้มเหลว:', mergeErr.message);
  }

  // 3. เริ่มต้นขั้นตอนตรวจสอบระดับมหาภาค Global Evaluator (Pillar 4)
  const evaluator = new GlobalEvaluator();
  const reportPath = path.join(process.cwd(), 'reports', 'global_evaluator_report.md');
  
  try {
    await evaluator.evaluate(mergedFilePath, srsRequirement, reportPath);
  } catch (evalErr: any) {
    console.error('❌ [Evaluation Error] การประเมินผลลัพธ์ล้มเหลว:', evalErr.message);
  }

  const endTime = Date.now();
  console.log('\n=================================================================================');
  console.log('📊 [บทสรุปข้อมูลการทดลองเพื่อใช้เขียนในบทที่ 5 (Results)]');
  const durationSeconds = (endTime - startTime) / 1000;
  console.log(`   - ระยะเวลารวมที่ใช้ประมวลผล : ${durationSeconds.toFixed(2)} วินาที`);
  console.log(`   - รายงานการตรวจสอบระบบ    : ดูที่ reports/global_evaluator_report.md`);
  console.log('=================================================================================');

  // 4. บันทึกสถิติ Telemetry (Pillar 5)
  const telemetryPath = path.join(process.cwd(), 'reports', `telemetry_report_${projectId}.md`);
  try {
    await generateTelemetryReport(projectId, durationSeconds, telemetryPath);
  } catch (telErr: any) {
    console.error('❌ [Telemetry Error] การบันทึกสถิติล้มเหลว:', telErr.message);
  }

  // ปิดโปรเซสท่อน้ำเลี้ยงทั้งหมดอย่างปลอดภัยเมื่อสิ้นสุดการรันระบบใหญ่
  await agentJobQueue.close();
  await factoryWorker.close();
  await pgPool.end();
  process.exit(0);
}

main();

// src/test-run.ts
import { dispatchMassiveTasks, agentJobQueue, factoryWorker } from './orchestrator/research-orchestration-engine';
import { Pool } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });

async function executeTestPipeline() {
  console.log('🏁 [Test] เริ่มต้นระบบทดสอบการต่อเชื่อมท่อน้ำเลี้ยงงานวิจัย...');
  
  const mockProjectId = `proj_mock_${Date.now().toString().slice(-4)}`;
  const mockRequirement = "Create a secure RBAC permission router logic.";
  
  // 1. แตกงานขนานขนาดเล็กจำนวน 5 ชิ้นเพื่อตรวจสอบระบบก่อนขยายสเกลเป็น 1,000
  await dispatchMassiveTasks(mockProjectId, mockRequirement, 5);

  console.log('⏳ [Test] กำลังรอให้สายพาน Worker Node เคลียร์งาน (ตรวจเช็คสเตตัสในฐานข้อมูลแบบ Real-time)...');
  let attempts = 0;
  const maxAttempts = 180; // รอสูงสุด 180 วินาที (3 นาที สำหรับโมเดลที่ใช้ความสร้างสรรค์สูง/มีระบบคิดวิเคราะห์)
  while (attempts < maxAttempts) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const checkRes = await pgPool.query(
      `SELECT current_status, COUNT(*) FROM agent_task_state 
       WHERE project_id = $1 group by current_status`,
      [mockProjectId]
    );
    console.log(`[Attempt ${attempts}] DB state:`, checkRes.rows);
    
    // Check if there are any tasks in QUEUED or DEVELOPING
    const pendingRes = await pgPool.query(
      `SELECT COUNT(*) FROM agent_task_state 
       WHERE project_id = $1 AND current_status IN ('QUEUED', 'DEVELOPING')`,
      [mockProjectId]
    );
    const pendingCount = parseInt(pendingRes.rows[0].count);
    console.log(`[Attempt ${attempts}] Pending tasks count:`, pendingCount);
    
    if (pendingCount === 0) {
      break;
    }
    attempts++;
  }

  // 2. ดึงข้อมูลรายงานผลจริงจาก PostgreSQL ขึ้นมาเช็ค
  console.log('\n📊 [รายงานสเตตัสและต้นทุนสะสมจริงจาก PostgreSQL]');
  console.log('---------------------------------------------------------------------------------');
  
  try {
    const res = await pgPool.query(
      `SELECT task_id, current_status, accumulated_token_cost FROM agent_task_state WHERE project_id = $1`,
      [mockProjectId]
    );
    console.log('Final query results:', res.rows);
    console.table(res.rows);
  } catch (error) {
    console.error('❌ [Test] ไม่สามารถดึงรายงานสเตตัสได้:', error);
  } finally {
    // 3. เคลียร์ Connection ทั้งหมดเพื่อปิดโปรเซสอย่างปลอดภัย
    await agentJobQueue.close();
    await factoryWorker.close();
    await pgPool.end();
    console.log('\n🛑 ปิดการเชื่อมต่อและเคลียร์โปรเซสหลังบ้านสำเร็จ');
    process.exit(0);
  }
}

executeTestPipeline();

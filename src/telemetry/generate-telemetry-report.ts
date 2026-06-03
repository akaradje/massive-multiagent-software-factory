// src/telemetry/generate-telemetry-report.ts
import { Pool } from 'pg';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

export async function generateTelemetryReport(projectId: string, durationSeconds: number, outputPath: string) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  
  try {
    const res = await pool.query(
      `SELECT 
         current_status, 
         COUNT(*) as count, 
         SUM(accumulated_token_cost) as total_cost,
         SUM(iteration_count) as total_retries
       FROM agent_task_state 
       WHERE project_id = $1 
       GROUP BY current_status`,
      [projectId]
    );

    let totalTasks = 0;
    let verifiedCount = 0;
    let failedCount = 0;
    let totalCost = 0;
    let totalRetries = 0;

    res.rows.forEach(row => {
      const count = parseInt(row.count, 10);
      totalTasks += count;
      totalCost += parseFloat(row.total_cost || '0');
      totalRetries += parseInt(row.total_retries || '0', 10);

      if (row.current_status === 'VERIFIED') {
        verifiedCount = count;
      } else if (row.current_status === 'FAILED') {
        failedCount = count;
      }
    });

    const successRate = totalTasks > 0 ? (verifiedCount / totalTasks) * 100 : 0;
    const avgCostPerAgent = totalTasks > 0 ? totalCost / totalTasks : 0;

    // Fetch individual task details for table
    const detailRes = await pool.query(
      `SELECT task_id, current_status, iteration_count, accumulated_token_cost
       FROM agent_task_state
       WHERE project_id = $1
       ORDER BY task_id`,
      [projectId]
    );

    const detailRows = detailRes.rows.map(row => 
      `| ${row.task_id} | ${row.current_status} | ${row.iteration_count} | $${parseFloat(row.accumulated_token_cost).toFixed(6)} |`
    ).join('\n');

    const reportContent = `# Chapter 5: Telemetry & Results Analysis Report
## Project ID: ${projectId}

### 📊 Macro Metrics Summary

| Metric | Value |
| :--- | :--- |
| **Total Sub-Agents** | ${totalTasks} |
| **Successful Verifications (Sandbox)** | ${verifiedCount} |
| **Failed Agents** | ${failedCount} |
| **Success Rate** | ${successRate.toFixed(2)}% |
| **Total Retries & Reschedules** | ${totalRetries} |
| **Total Token Cost (USD)** | $${totalCost.toFixed(6)} USD |
| **Average Cost per Agent** | $${avgCostPerAgent.toFixed(6)} USD |
| **Total Duration** | ${durationSeconds.toFixed(2)} seconds |

### 🛠️ Individual Agent State Matrix

| Task ID | Current Status | Retry Count | Token Cost (USD) |
| :--- | :--- | :--- | :--- |
${detailRows}

---
*Report generated automatically by the Massive AI Multi-Agent Research Factory telemetry pipeline on ${new Date().toISOString()}*
`;

    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(outputPath, reportContent, 'utf-8');
    console.log(`📊 [Telemetry] รายงานสถิติถูกบันทึกสำเร็จที่: ${outputPath}`);

  } catch (error: any) {
    console.error('❌ [Telemetry] ข้อผิดพลาดในการสร้างรายงาน:', error.message);
  } finally {
    await pool.end();
  }
}

// Support running directly from command line
if (require.main === module) {
  const projId = process.argv[2];
  if (!projId) {
    console.error('Usage: ts-node generate-telemetry-report.ts <project_id> [duration_seconds]');
    process.exit(1);
  }
  const duration = parseFloat(process.argv[3] || '0');
  const outPath = path.join(process.cwd(), 'reports', `telemetry_report_${projId}.md`);
  generateTelemetryReport(projId, duration, outPath);
}

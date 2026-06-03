// src/database/init-db.ts
import { Pool } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function initializeDatabase() {
  console.log('⏳ [Database] กำลังเชื่อมต่อ PostgreSQL เพื่อจัดเตรียมตารางสเตตัส Matrix...');
  const client = await pool.connect();
  
  const createTableQuery = `
    CREATE TABLE IF NOT EXISTS agent_task_state (
        task_id VARCHAR(100) PRIMARY KEY,
        project_id VARCHAR(100) NOT NULL,
        current_status VARCHAR(50) NOT NULL, -- 'QUEUED', 'DEVELOPING', 'COMPLETED', 'FAILED'
        git_branch_name VARCHAR(100),
        iteration_count INT DEFAULT 0,
        last_trace_id VARCHAR(128),
        accumulated_token_cost NUMERIC(10, 6) DEFAULT 0.000000,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `;

  try {
    await client.query(createTableQuery);
    console.log('✅ [Database] ตาราง [agent_task_state] ถูกเตรียมพร้อมใช้งานแล้ว!');
  } catch (error) {
    console.error('❌ [Database] ไม่สามารถสร้างตารางในฐานข้อมูลได้:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

initializeDatabase();

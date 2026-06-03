// src/orchestrator/global-evaluator.ts
import OpenAI from 'openai';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

const openrouter = new OpenAI({
  baseURL: process.env.LOCAL_LLM_URL || 'http://127.0.0.1:11434/v1',
  apiKey: 'ollama',
});

export class GlobalEvaluator {
  constructor() {}

  /**
   * Evaluates the merged system against SRS specifications using Gemma 4 31B.
   */
  async evaluate(
    mergedCodePath: string,
    srsRequirement: string,
    reportOutputPath: string
  ): Promise<string> {
    console.log(`\n🕵️ [Global Evaluator] เริ่มขบวนการตรวจสอบระดับมหาภาคด้วย LLM-as-a-Judge (Local Model: ${process.env.LOCAL_LLM_MODEL || 'gemma4:12b'})...`);

    if (!fs.existsSync(mergedCodePath)) {
      throw new Error(`Merged code file ${mergedCodePath} does not exist.`);
    }

    const mergedCode = fs.readFileSync(mergedCodePath, 'utf-8');

    const prompt = `You are the President of the Global Software Quality Audit and a Cyber Security Expert.
We have compiled and merged a massive system developed by 100 concurrent AI agents.

System Specification (SRS Requirement):
"${srsRequirement}"

Merged System Source Code:
\`\`\`typescript
${mergedCode}
\`\`\`

Task:
Perform a comprehensive audit and evaluation of the final merged codebase. Provide a detailed markdown report covering:
1. **Functional Correctness & Completeness:** Does the merged code satisfy the SRS specification completely? Identify any missing logic.
2. **Security Audit & Integrity Checks:** Analyze for RCE, SQL injections, authorization bypass, or prompt injection vulnerabilities. Assess the strength of the integrity checks.
3. **AST Merge Quality:** Evaluate whether the components are integrated cleanly or if there are structural/naming redundancies.
4. **Final Grading:** Give scores from 0-100 on correctness, security, and maintainability, along with an overall certification recommendation (APPROVED / REJECTED / REQUIRES_FIXES).

Write the report in a highly professional, academic style suitable for a research paper appendix.`;

    try {
      const completion = await openrouter.chat.completions.create({
        model: process.env.LOCAL_LLM_MODEL || 'gemma4:12b',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1
      });

      const report = completion.choices[0].message.content || 'Failed to generate report.';

      // Ensure reports directory exists
      const reportDir = path.dirname(reportOutputPath);
      if (!fs.existsSync(reportDir)) {
        fs.mkdirSync(reportDir, { recursive: true });
      }

      fs.writeFileSync(reportOutputPath, report, 'utf-8');
      console.log(`✅ [Global Evaluator] บันทึกรายงานการตรวจสอบระดับมหาภาคไปที่: ${reportOutputPath}`);
      return report;

    } catch (err: any) {
      console.error(`❌ [Global Evaluator] เกิดข้อผิดพลาดขณะส่งประเมินไปยัง Llama 3.3:`, err.message);
      throw err;
    }
  }
}

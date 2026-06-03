// src/orchestrator/ast-merge.ts
import * as ts from 'typescript';
import * as fs from 'fs';
import * as path from 'path';
import OpenAI from 'openai';
import * as dotenv from 'dotenv';

dotenv.config();

const openrouter = new OpenAI({
  baseURL: process.env.LOCAL_LLM_URL || 'http://127.0.0.1:11434/v1',
  apiKey: 'ollama',
});

interface DeclarationInfo {
  name: string;
  kind: string; // 'Class', 'Function', 'Interface', 'TypeAlias', 'Variable'
  code: string;
  filePath: string;
}

export class ASTSemanticMerger {
  private imports: Map<string, Set<string>> = new Map(); // path -> set of imports
  private declarations: Map<string, DeclarationInfo[]> = new Map(); // name -> list of declarations
  private otherStatements: string[] = [];

  constructor() {}

  /**
   * Reads all TypeScript files in a directory and merges them.
   */
  async mergeDirectory(dirPath: string, outputFilePath: string): Promise<void> {
    console.log(`\n🔍 [AST Merger] กำลังวิเคราะห์โฟลเดอร์: ${dirPath}...`);
    
    if (!fs.existsSync(dirPath)) {
      throw new Error(`Directory ${dirPath} does not exist.`);
    }

    const files = fs.readdirSync(dirPath).filter(f => f.endsWith('.ts') && !f.includes('final_merged'));
    if (files.length === 0) {
      console.log('⚠️ [AST Merger] ไม่พบไฟล์ TypeScript สำหรับการผสานรวม');
      return;
    }

    console.log(`📂 [AST Merger] พบไฟล์ทั้งหมด ${files.length} ไฟล์ เตรียมทำการแปลงเป็น AST...`);

    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const content = fs.readFileSync(filePath, 'utf-8');
      this.parseFile(content, file);
    }

    // ทำการผสานรวมโค้ดและแก้ไขข้อขัดแย้งเชิงตรรกะ (Logical Conflicts)
    const mergedCode = await this.resolveConflictsAndGenerate();
    
    const outputDir = path.dirname(outputFilePath);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    fs.writeFileSync(outputFilePath, mergedCode, 'utf-8');
    console.log(`\n🎉 [AST Merger] ผสานรวมซอฟต์แวร์สำเร็จ! บันทึกไฟล์ไปที่: ${outputFilePath}`);
  }

  /**
   * Parsers file content using TypeScript Compiler API.
   */
  private parseFile(content: string, fileName: string): void {
    const sourceFile = ts.createSourceFile(
      fileName,
      content,
      ts.ScriptTarget.Latest,
      true
    );

    sourceFile.statements.forEach(statement => {
      // 1. จัดการ Import Declarations
      if (ts.isImportDeclaration(statement)) {
        this.processImport(statement, sourceFile);
      } 
      // 2. จัดการ Class Declarations
      else if (ts.isClassDeclaration(statement)) {
        this.processDeclaration(statement, 'Class', sourceFile, fileName);
      } 
      // 3. จัดการ Function Declarations
      else if (ts.isFunctionDeclaration(statement)) {
        this.processDeclaration(statement, 'Function', sourceFile, fileName);
      } 
      // 4. จัดการ Interface Declarations
      else if (ts.isInterfaceDeclaration(statement)) {
        this.processDeclaration(statement, 'Interface', sourceFile, fileName);
      } 
      // 5. จัดการ Type Alias Declarations
      else if (ts.isTypeAliasDeclaration(statement)) {
        this.processDeclaration(statement, 'TypeAlias', sourceFile, fileName);
      } 
      // 6. จัดการ Variable Statement
      else if (ts.isVariableStatement(statement)) {
        this.processVariableStatement(statement, sourceFile, fileName);
      } 
      // 7. จัดการ Statements อื่นๆ
      else {
        const code = statement.getText(sourceFile);
        if (code.trim()) {
          this.otherStatements.push(code);
        }
      }
    });
  }

  private processImport(node: ts.ImportDeclaration, sourceFile: ts.SourceFile) {
    const moduleSpecifier = node.moduleSpecifier.getText(sourceFile).replace(/['"]/g, '');
    const importClause = node.importClause;

    if (!importClause) return;

    if (!this.imports.has(moduleSpecifier)) {
      this.imports.set(moduleSpecifier, new Set());
    }

    const set = this.imports.get(moduleSpecifier)!;

    // Handle named imports e.g., import { A, B } from 'C';
    if (importClause.namedBindings && ts.isNamedImports(importClause.namedBindings)) {
      importClause.namedBindings.elements.forEach(el => {
        set.add(el.name.text);
      });
    }
    // Handle default import e.g., import A from 'C';
    if (importClause.name) {
      set.add(`default as ${importClause.name.text}`);
    }
  }

  private processDeclaration(
    node: ts.NamedDeclaration,
    kind: string,
    sourceFile: ts.SourceFile,
    fileName: string
  ) {
    const name = node.name ? node.name.getText(sourceFile) : 'anonymous';
    const code = node.getText(sourceFile);

    if (!this.declarations.has(name)) {
      this.declarations.set(name, []);
    }

    this.declarations.get(name)!.push({
      name,
      kind,
      code,
      filePath: fileName
    });
  }

  private processVariableStatement(
    node: ts.VariableStatement,
    sourceFile: ts.SourceFile,
    fileName: string
  ) {
    node.declarationList.declarations.forEach(dec => {
      const name = dec.name.getText(sourceFile);
      const code = node.getText(sourceFile); // Use the whole statement to preserve const/let modifiers

      if (!this.declarations.has(name)) {
        this.declarations.set(name, []);
      }

      this.declarations.get(name)!.push({
        name,
        kind: 'Variable',
        code,
        filePath: fileName
      });
    });
  }

  /**
   * Resolves conflicts semantically using Gemma 4 31B and formats the final module.
   */
  private async resolveConflictsAndGenerate(): Promise<string> {
    const outputImports: string[] = [];
    const outputDeclarations: string[] = [];

    // 1. Generate Merged Imports
    for (const [moduleSpecifier, bindings] of this.imports.entries()) {
      const namedBindings = Array.from(bindings);
      const defaultImport = namedBindings.find(b => b.startsWith('default as '));
      const filteredNamed = namedBindings.filter(b => !b.startsWith('default as '));

      let importStr = 'import ';
      if (defaultImport) {
        importStr += defaultImport.replace('default as ', '');
        if (filteredNamed.length > 0) {
          importStr += `, { ${filteredNamed.join(', ')} }`;
        }
      } else if (filteredNamed.length > 0) {
        importStr += `{ ${filteredNamed.join(', ')} }`;
      } else {
        continue;
      }
      importStr += ` from '${moduleSpecifier}';`;
      outputImports.push(importStr);
    }

    // 2. Resolve Declaration Conflicts
    console.log(`\n⚖️ [AST Merger] เริ่มวิเคราะห์ความขัดแย้งทางตรรกะและชื่อซ้ำ...`);
    
    for (const [name, decList] of this.declarations.entries()) {
      if (decList.length === 1) {
        // ไม่มีข้อขัดแย้ง โยนเข้าผลลัพธ์โดยตรง
        outputDeclarations.push(decList[0].code);
      } else {
        // มีชื่อซ้ำกัน! ตรวจสอบว่าโค้ดเหมือนกันทุกประการหรือไม่
        const firstCode = this.normalizeCode(decList[0].code);
        const allIdentical = decList.every(dec => this.normalizeCode(dec.code) === firstCode);

        if (allIdentical) {
          console.log(`   💡 [ชื่อซ้ำแต่โค้ดเหมือนกัน] เคลียร์ซ้ำอัตโนมัติสำหรับ: ${name}`);
          outputDeclarations.push(decList[0].code);
        } else {
          console.log(`   ⚠️ [ความขัดแย้งเชิงตรรกะ] พบโค้ดต่างกันในชื่อเดียวกัน: "${name}" ในไฟล์ [${decList.map(d => d.filePath).join(', ')}]`);
          console.log(`     -> กำลังส่งให้ Local Model (${process.env.LOCAL_LLM_MODEL || 'gemma4:12b'}) ตัดสินใจรวมตรรกะเชิงโครงสร้าง...`);
          
          const mergedDeclaration = await this.callLLMToMerge(name, decList);
          outputDeclarations.push(mergedDeclaration);
        }
      }
    }

    // 3. Assemble Final Output
    const header = `/**\n * 🏭 [Smart Software Factory] AUTO-GENERATED UNIFIED SYSTEM\n * Merged on: ${new Date().toISOString()}\n */\n\n`;
    
    return [
      header,
      outputImports.join('\n'),
      '\n',
      outputDeclarations.join('\n\n'),
      '\n',
      this.otherStatements.join('\n\n')
    ].join('\n');
  }

  /**
   * Helper to normalize code for simple string comparison.
   */
  private normalizeCode(code: string): string {
    return code.replace(/\s+/g, ' ').trim();
  }

  /**
   * Calls Gemma 4 31B on OpenRouter to merge conflicting code blocks semantically.
   */
  private async callLLMToMerge(name: string, declarations: DeclarationInfo[]): Promise<string> {
    const prompt = `You are a Senior Principal Software Architect.
We are merging code blocks generated by multiple independent AI agents into a unified software system.
We found a structural naming conflict for declaration: "${name}".

Below are the conflicting implementations from different files:

${declarations.map((dec, i) => `--- Implementation ${i + 1} (from file: ${dec.filePath}) ---
${dec.code}
`).join('\n')}

Task:
Merge these conflicting declarations into a SINGLE unified declaration.
Rules:
1. Ensure all functionalities, fields, and logical requirements of both implementations are retained.
2. The merged code must compile in TypeScript.
3. Make sure to export the merged element (e.g. use "export class" or "export function" as appropriate).
4. Return ONLY the TypeScript code block, no markdown container, no explanation.

Provide only the merged code:`;

    try {
      const completion = await openrouter.chat.completions.create({
        model: process.env.LOCAL_LLM_MODEL || 'gemma4:12b',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2
      });

      let mergedCode = completion.choices[0].message.content || '';
      // Clean up markdown code blocks if any
      mergedCode = mergedCode.replace(/```typescript/g, '').replace(/```javascript/g, '').replace(/```/g, '').trim();
      return mergedCode;
    } catch (err: any) {
      console.error(`❌ [AST Merger] เกิดข้อผิดพลาดขณะผสานรวมด้วย LLM:`, err.message);
      // Fallback to taking the first one in case of complete API failure
      console.log(`⚠️ [Fallback] ใช้ Implementation 1 เนื่องจาก API ล้มเหลว`);
      return declarations[0].code;
    }
  }
}

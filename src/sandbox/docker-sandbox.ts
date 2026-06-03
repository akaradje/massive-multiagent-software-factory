// src/sandbox/docker-sandbox.ts
import Docker from 'dockerode';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

export interface SandboxResult {
  success: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

// Translate Windows paths (e.g., C:\research\src) to WSL paths (e.g., /mnt/c/research/src)
function toWslPath(winPath: string): string {
  const cleanPath = winPath.replace(/\\/g, '/');
  const driveRegex = /^([a-zA-Z]):/;
  if (driveRegex.test(cleanPath)) {
    return cleanPath.replace(driveRegex, (_, drive) => `/mnt/${drive.toLowerCase()}`);
  }
  return cleanPath;
}

export class DockerSandbox {
  private docker: Docker;

  constructor() {
    // Connect to Docker daemon inside WSL via the exposed local TCP endpoint
    this.docker = new Docker({ host: '127.0.0.1', port: 2375 });
  }

  /**
   * Transpiles and executes TypeScript/JavaScript code inside an isolated Docker container.
   * Runs offline with a timeout.
   */
  async runCode(
    code: string,
    jobId: string,
    timeoutMs: number = 5000
  ): Promise<SandboxResult> {
    const tempDir = path.join(process.cwd(), 'src', 'generated', 'sandbox_temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const tempFileName = `${jobId}.js`;
    const tempFilePath = path.join(tempDir, tempFileName);

    try {
      // 1. Transpile TypeScript to CommonJS JavaScript using TS Compiler API
      const transpileResult = ts.transpileModule(code, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          noImplicitUseStrict: true
        }
      });

      // Write the transpiled code to the temp file
      fs.writeFileSync(tempFilePath, transpileResult.outputText, 'utf-8');

      // 2. Prepare container config
      const containerConfig: Docker.ContainerCreateOptions = {
        Image: 'node:20-alpine',
        Cmd: ['node', `/app/${tempFileName}`],
        HostConfig: {
          NetworkMode: 'none', // 🔒 Zero-Trust: Network disabled
          Binds: [
            `${toWslPath(tempDir)}:/app:ro` // Mount directory read-only
          ],
          Memory: 128 * 1024 * 1024, // 🛑 Limit memory to 128MB
          NanoCpus: 1000000000 // 🛑 Limit to 1 CPU core (1 billion nanoseconds of CPU time per second)
        }
      };

      // 3. Create and start container
      const container = await this.docker.createContainer(containerConfig);
      await container.start();

      // 4. Implement Timeout & Wait
      const waitPromise = container.wait();
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT')), timeoutMs)
      );

      let executionError = false;
      let exitCode = 0;

      try {
        const waitResult = await Promise.race([waitPromise, timeoutPromise]);
        exitCode = waitResult.StatusCode;
      } catch (err: any) {
        executionError = true;
        if (err.message === 'TIMEOUT') {
          // Force stop and kill container
          await container.stop().catch(() => {});
          await container.remove().catch(() => {});
          return {
            success: false,
            stdout: '',
            stderr: 'Execution timed out (exceeded limit of 5s). Possible infinite loop.',
            error: 'TIMEOUT'
          };
        }
        throw err;
      }

      // 5. Get Logs (stdout and stderr)
      const logsBuffer = await container.logs({
        stdout: true,
        stderr: true,
        tail: 100
      });

      // Parse Docker log frame format (first 8 bytes of each frame contain header info)
      // Docker logs multiplex stdout/stderr by prefixing each line with an 8-byte header:
      // [stream type (1 byte), 3 bytes padding, 4 bytes payload size]
      let stdout = '';
      let stderr = '';
      
      let offset = 0;
      while (offset < logsBuffer.length) {
        if (offset + 8 > logsBuffer.length) break;
        const type = logsBuffer.readUInt8(offset);
        const size = logsBuffer.readUInt32BE(offset + 4);
        offset += 8;

        if (offset + size > logsBuffer.length) break;
        const content = logsBuffer.toString('utf8', offset, offset + size);
        offset += size;

        if (type === 1) {
          stdout += content;
        } else if (type === 2) {
          stderr += content;
        }
      }

      // Cleanup
      await container.remove().catch(() => {});

      return {
        success: exitCode === 0 && !executionError,
        stdout: stdout.trim(),
        stderr: stderr.trim()
      };

    } catch (error: any) {
      return {
        success: false,
        stdout: '',
        stderr: '',
        error: error.message || 'Unknown sandbox error'
      };
    } finally {
      // Clean up the temp JS file
      if (fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch (_) {}
      }
    }
  }
}

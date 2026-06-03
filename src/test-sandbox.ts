// src/test-sandbox.ts
import { DockerSandbox } from './sandbox/docker-sandbox';

async function test() {
  const sandbox = new DockerSandbox();

  console.log('🔄 [Sandbox Test] Running Test 1: Simple JS execution...');
  const res1 = await sandbox.runCode(`
    console.log("Hello from sandbox");
    const a = 10;
    const b = 20;
    console.log("Sum:", a + b);
  `, 'test_simple');
  console.log('Result 1:', res1);

  console.log('\n🔄 [Sandbox Test] Running Test 2: TS transpile execution...');
  const res2 = await sandbox.runCode(`
    export class Calculator {
      add(a: number, b: number): number {
        return a + b;
      }
    }
    const calc = new Calculator();
    console.log("TS Calc Result:", calc.add(5, 7));
  `, 'test_ts');
  console.log('Result 2:', res2);

  console.log('\n🔄 [Sandbox Test] Running Test 3: Infinite loop timeout (2s limit)...');
  const res3 = await sandbox.runCode(`
    console.log("Starting loop...");
    while(true) {}
  `, 'test_loop', 2000);
  console.log('Result 3:', res3);

  console.log('\n🔄 [Sandbox Test] Running Test 4: Network isolation (should error)...');
  const res4 = await sandbox.runCode(`
    const dns = require('dns');
    dns.resolve('google.com', (err) => {
      if (err) {
        console.error('DNS Resolve Failed as expected:', err.message);
      } else {
        console.log('Resolved!');
      }
    });
  `, 'test_network');
  console.log('Result 4:', res4);
}

test();

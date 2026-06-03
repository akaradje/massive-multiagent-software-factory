// src/test-direct.ts
import OpenAI from 'openai';
import * as dotenv from 'dotenv';

dotenv.config();

const openrouter = new OpenAI({
  baseURL: process.env.LOCAL_LLM_URL || 'http://127.0.0.1:11434/v1',
  apiKey: 'ollama',
});

async function main() {
  const modelName = process.env.LOCAL_LLM_MODEL || 'gemma4:12b';
  console.log(`Testing connection to local Ollama with model: ${modelName}...`);
  try {
    const response = await openrouter.chat.completions.create({
      model: modelName,
      messages: [{ role: 'user', content: 'Say hello.' }],
    });
    console.log('Success! Response:', response.choices[0].message.content);
    console.log('Usage:', response.usage);
  } catch (err: any) {
    console.error('Error during OpenRouter call:', err.message);
    if (err.response) {
      console.error('Response data:', err.response.data);
    }
  }
}

main();

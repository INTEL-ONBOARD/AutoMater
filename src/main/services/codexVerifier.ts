import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type CodexVerification = {
  ok: boolean;
  output: string;
};

export async function verifyCodexLogin(): Promise<CodexVerification> {
  try {
    const { stdout, stderr } = await execFileAsync('codex', ['login', 'status'], {
      timeout: 15_000
    });
    const output = `${stdout}\n${stderr}`.trim();

    return {
      ok: /logged in/i.test(output),
      output
    };
  } catch (error) {
    return {
      ok: false,
      output: error instanceof Error ? error.message : 'Unable to run codex login status.'
    };
  }
}

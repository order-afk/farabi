/** What the server commands share: asking the operator, and failing without technical details. */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { z } from "zod";

/** An expected failure whose Turkish message is safe to show the operator. */
export class CliError extends Error {}

/** Asks on the terminal. Piped stdin (one answer per line) also works. */
export function createPrompter() {
  const interactive = Boolean(process.stdin.isTTY);
  let muted = false;
  // readline echoes typed characters here; dropping them hides the password.
  const echo = new Writable({
    write(chunk, _encoding, done) {
      if (interactive && !muted) {
        process.stdout.write(chunk);
      }
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: echo,
    terminal: interactive,
  });
  const lines = rl[Symbol.asyncIterator]();

  async function readAnswer(label: string, hidden: boolean): Promise<string> {
    if (interactive) {
      rl.setPrompt(`${label}: `);
      rl.prompt();
    } else {
      process.stdout.write(`${label}: `);
    }
    muted = hidden;
    const next = await lines.next();
    muted = false;
    if (hidden || !interactive) {
      process.stdout.write("\n");
    }
    if (next.done) {
      throw new CliError("Giriş tamamlanmadı; hiçbir değişiklik yapılmadı.");
    }
    return next.value;
  }

  return {
    /** Asks again after an invalid answer at a terminal; fails for piped input. */
    async ask(
      label: string,
      schema: z.ZodType<string>,
      options: { hidden?: boolean } = {},
    ): Promise<string> {
      for (;;) {
        const parsed = schema.safeParse(
          await readAnswer(label, options.hidden ?? false),
        );
        if (parsed.success) {
          return parsed.data;
        }
        const message = parsed.error.issues[0]?.message ?? "Geçersiz değer.";
        if (!interactive) {
          throw new CliError(message);
        }
        process.stdout.write(`  ${message}\n`);
      }
    },
    close: () => rl.close(),
  };
}

/** Never prints raw driver errors: they can contain query parameters. */
function describeFailure(err: unknown): string {
  if (err instanceof CliError) {
    return err.message;
  }
  const source = err instanceof Error && err.cause ? err.cause : err;
  const code =
    typeof source === "object" && source !== null && "code" in source
      ? String(source.code)
      : "bilinmiyor";
  return code === "42P01"
    ? "Veritabanı tabloları bulunamadı. Önce scripts/ops/setup-pardus.sh betiğini çalıştırın."
    : `Veritabanı işlemi tamamlanamadı (hata kodu: ${code}).`;
}

export function runCommand(main: () => Promise<void>): void {
  main().catch((err: unknown) => {
    console.error(`HATA: ${describeFailure(err)}`);
    process.exitCode = 1;
  });
}

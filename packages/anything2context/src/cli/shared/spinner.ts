import ora from "ora";

export async function withSpinner<T>(
  text: string,
  task: () => Promise<T>,
): Promise<T> {
  if (
    !process.stdout.isTTY ||
    !process.stderr.isTTY ||
    process.env.CI ||
    process.env.TERM === "dumb"
  )
    return task();

  const spinner = ora({ text, color: false, discardStdin: false });
  const timer = setTimeout(() => spinner.start(), 150);
  try {
    return await task();
  } finally {
    clearTimeout(timer);
    if (spinner.isSpinning) spinner.stop();
  }
}

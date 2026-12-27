export interface Io {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export const terminalIo: Io = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

export function writeJson(io: Io, value: unknown) {
  io.stdout(JSON.stringify(value, null, 2) + "\n");
}

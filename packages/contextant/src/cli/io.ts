export interface Io {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Baca satu baris jawaban dari stdin. */
  readonly readLine: () => Promise<string>;
}

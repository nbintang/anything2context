import type { RestoreOptions } from "@anything2context/core";
import type { ResourceMode } from "@anything2context/storage";
import type { Io } from "@/cli/shared/io";

export interface CommandOptions {
  custom: string[];
  mode?: ResourceMode;
  apply?: string;
  plan?: string;
  destination?: string;
  cleanup?: boolean;
  layout?: boolean;
  toml?: boolean;
  consolidate?: boolean;
  objective?: string;
  summary?: string;
  dir?: string;
  projectRoot?: string;
  clientReview?: boolean;
  home?: string;
  port?: string;
  output?: string;
  profile?: string;
  assumeYes?: boolean;
  includeDependencies?: boolean;
  includeInstructions?: boolean;
  allowPartial?: boolean;
  dryRun?: boolean;
  restoreMode?: RestoreOptions["mode"];
  global?: boolean;
  projectOnly?: boolean;
  includeEnhancementHistory?: boolean;
}

export interface CommandContext {
  readonly io: Io;
  readonly version: string;
}

export type CommandHandler<Operands extends unknown[] = []> = (
  options: CommandOptions,
  context: CommandContext,
  ...operands: Operands
) => Promise<number>;

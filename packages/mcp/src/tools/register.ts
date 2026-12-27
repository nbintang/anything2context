import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { encode, report } from "@/responses";

const annotations = { readOnlyHint: true, openWorldHint: false };

export function toolRegistrar(server: McpServer) {
  function tool<I extends z.ZodObject>(
    name: string,
    description: string,
    inputSchema: I,
    outputSchema: z.ZodObject,
    read: (args: z.output<I>) => Promise<Record<string, unknown>>,
  ) {
    server.registerTool<z.ZodObject, z.ZodObject>(
      name,
      { description, inputSchema, outputSchema, annotations },
      async (args) => {
        try {
          const structuredContent = outputSchema.parse(
            await read(inputSchema.parse(args)),
          );
          return {
            structuredContent,
            content: [
              { type: "text" as const, text: encode(structuredContent) },
            ],
          };
        } catch (error) {
          const { code, message } = report(error, name);
          return {
            isError: true as const,
            content: [
              { type: "text" as const, text: encode({ code, message }) },
            ],
          };
        }
      },
    );
  }
  return tool;
}

export type RegisterTool = ReturnType<typeof toolRegistrar>;

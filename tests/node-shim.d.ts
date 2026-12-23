// The few Node APIs the tests use (the project doesn't depend on @types/node).
declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string): { indexOf(s: string): number; readUInt32BE(at: number): number };
  export function writeFileSync(path: string, data: string): void;
}
declare const process: { env: Record<string, string | undefined> };

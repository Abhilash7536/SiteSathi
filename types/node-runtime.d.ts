// Minimal declarations for the Node built-ins used by the production server.
// This keeps the offline toolchain independent of a separate Node types package.
declare const process: { env: Record<string, string | undefined> };
declare namespace NodeJS {
  interface ErrnoException extends Error { code?: string }
}
interface Buffer extends Uint8Array {
  toString(encoding?: 'utf8' | 'hex'): string;
}
declare const Buffer: {
  byteLength(value: string | Uint8Array): number;
  from(value: string | Uint8Array): Buffer;
  concat(chunks: readonly Uint8Array[]): Buffer;
};

declare module 'node:crypto' {
  interface Hash {
    update(value: string | Uint8Array): this;
    digest(encoding: 'hex'): string;
  }
  export function createHash(algorithm: string): Hash;
  export function randomBytes(size: number): Buffer;
  export function scrypt(password:string,salt:string,length:number,options:{N:number;r:number;p:number;maxmem:number},callback:(error:Error|null,result:Buffer)=>void):void;
  export function timingSafeEqual(a:Uint8Array,b:Uint8Array):boolean;
}
declare module 'node:fs' {
  export function mkdirSync(path: string, options: { recursive: true; mode?: number }): string | undefined;
}
declare module 'node:fs/promises' {
  export function readFile(path: string): Promise<Buffer>;
}
declare module 'node:path' {
  export const sep: string;
  export function dirname(path: string): string;
  export function extname(path: string): string;
  export function resolve(...segments: string[]): string;
}
declare module 'node:sqlite' {
  type Value = null | number | bigint | string | Uint8Array;
  interface StatementSync {
    get(...bindings: Value[]): Record<string, Value> | undefined;
    run(...bindings: Value[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
declare module 'node:http' {
  export interface IncomingMessage extends AsyncIterable<Buffer> {
    socket: { remoteAddress?: string };
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined> & { host?: string };
  }
  export interface ServerResponse {
    readonly headersSent: boolean;
    writeHead(status: number, headers?: Record<string, string | number | readonly string[]>): this;
    end(body?: string | Uint8Array): this;
  }
  interface Server {
    requestTimeout: number;
    headersTimeout: number;
    listen(port: number, host: string, callback: () => void): this;
  }
  export function createServer(listener: (req: IncomingMessage, res: ServerResponse) => void): Server;
}

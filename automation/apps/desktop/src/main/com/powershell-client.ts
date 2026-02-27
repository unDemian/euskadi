import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";

interface RpcRequest {
  id: number;
  method: string;
  params?: unknown;
}

interface RpcResponse {
  id: number;
  ok: boolean;
  code?: string;
  message?: string;
  data?: unknown;
}

interface PendingRequest {
  resolve: (value: RpcResponse) => void;
  reject: (reason?: unknown) => void;
  timeoutHandle: ReturnType<typeof setTimeout>;
  method: string;
  timeoutMs: number;
  startedAtMs: number;
}

interface RpcRequestOptions {
  timeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const STDERR_BUFFER_MAX_CHARS = 16_000;
const METHOD_TIMEOUTS_MS: Record<string, number> = {
  "health.ping": 45_000,
  "project.open": 60_000,
  "project.scanStructure": 60_000,
  "project.applyImport": 180_000,
  "project.saveAndClose": 60_000,
  "project.abort": 15_000
};

export class PowerShellJsonRpcClient extends EventEmitter {
  private process: ChildProcessWithoutNullStreams | null = null;
  private requestId = 0;
  private readonly pending = new Map<number, PendingRequest>();
  private stdoutBuffer = "";
  private stderrBuffer = "";
  private processStartedAtMs: number | null = null;

  constructor(private readonly scriptPath: string) {
    super();
  }

  start(): void {
    if (process.platform !== "win32") {
      return;
    }

    this.emitDiagnostic(`Spawning PowerShell bridge process using script "${this.scriptPath}"`);
    this.process = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", this.scriptPath], {
      stdio: "pipe"
    });
    this.processStartedAtMs = Date.now();
    this.emitDiagnostic(`PowerShell bridge process started (pid: ${this.process.pid ?? "unknown"})`);

    this.process.stdout.on("data", (chunk) => {
      this.stdoutBuffer += String(chunk);
      this.consumeStdout();
    });

    this.process.stderr.on("data", (chunk) => {
      const message = String(chunk);
      this.appendToStderrBuffer(message);
      this.emit("stderr", message);
    });

    this.process.on("error", (error) => {
      this.emitDiagnostic(`PowerShell bridge process error: ${error instanceof Error ? error.message : String(error)}`);
      this.emit("exit", {
        code: null,
        signal: null,
        stderrTail: this.stderrBuffer
      });
    });

    this.process.on("exit", (code, signal) => {
      const uptimeMs =
        this.processStartedAtMs === null ? null : Number((Date.now() - this.processStartedAtMs).toFixed(3));
      this.emitDiagnostic(
        `PowerShell bridge process exited (code: ${code ?? "null"}, signal: ${signal ?? "null"}, uptimeMs: ${uptimeMs ?? "n/a"}, pending: ${this.pending.size})`
      );
      this.emit("exit", {
        code,
        signal,
        stderrTail: this.stderrBuffer
      });

      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timeoutHandle);
        const stderrSuffix = this.stderrBuffer ? `; stderr: ${this.stderrBuffer.trim()}` : "";
        pending.reject(
          new Error(
            `PowerShell bridge exited before response for request ${id} (${pending.method}); exit code ${code ?? "null"}${stderrSuffix}`
          )
        );
      }
      this.pending.clear();
      this.process = null;
      this.processStartedAtMs = null;
      this.stderrBuffer = "";
    });
  }

  stop(reason?: string): void {
    if (!this.process) {
      return;
    }
    this.emitDiagnostic(
      `Stopping PowerShell bridge process (pid: ${this.process.pid ?? "unknown"}, reason: ${reason ?? "unspecified"})`
    );
    this.process.kill();
  }

  async request(method: string, params?: unknown, options?: RpcRequestOptions): Promise<RpcResponse> {
    if (process.platform !== "win32") {
      return {
        id: -1,
        ok: false,
        code: "COM_NOT_AVAILABLE",
        message: "Microsoft Project COM automation is only available on Windows"
      };
    }

    if (!this.process) {
      this.start();
    }

    if (!this.process) {
      throw new Error("Failed to initialize PowerShell bridge process");
    }

    const id = ++this.requestId;
    const payload: RpcRequest = { id, method, params };
    const timeoutMs = this.resolveTimeoutMs(method, options?.timeoutMs);
    this.emitDiagnostic(
      `Dispatching request id=${id} method=${method} timeoutMs=${timeoutMs} pendingBefore=${this.pending.size}`
    );

    const responsePromise = new Promise<RpcResponse>((resolve, reject) => {
      const startedAtMs = Date.now();
      const timeoutHandle = setTimeout(() => {
        const pending = this.pending.get(id);
        if (!pending) {
          return;
        }

        this.pending.delete(id);
        const stderrSuffix = this.stderrBuffer ? `; stderr: ${this.stderrBuffer.trim()}` : "";
        const elapsedMs = Number((Date.now() - pending.startedAtMs).toFixed(3));
        const timeoutError = new Error(
          `PowerShell bridge request timed out after ${pending.timeoutMs}ms for ${pending.method} (id ${id}, elapsed ${elapsedMs}ms, pending ${this.pendingSnapshot()})${stderrSuffix}`
        );
        pending.reject(timeoutError);
        this.emit("stderr", timeoutError.message);
        this.stop(`request timeout for id=${id} method=${pending.method}`);
      }, timeoutMs);

      this.pending.set(id, {
        resolve,
        reject,
        timeoutHandle,
        method,
        timeoutMs,
        startedAtMs
      });
    });

    this.process.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
      if (!error) {
        return;
      }
      const pending = this.pending.get(id);
      if (!pending) {
        return;
      }
      this.pending.delete(id);
      clearTimeout(pending.timeoutHandle);
      pending.reject(new Error(`Failed to send request ${id} to PowerShell bridge: ${error.message}`));
      this.emitDiagnostic(`Failed to write request id=${id} method=${pending.method}: ${error.message}`);
    });

    return responsePromise;
  }

  private resolveTimeoutMs(method: string, explicitTimeoutMs?: number): number {
    if (typeof explicitTimeoutMs === "number" && explicitTimeoutMs > 0) {
      return explicitTimeoutMs;
    }
    return METHOD_TIMEOUTS_MS[method] ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private consumeStdout(): void {
    const lines = this.stdoutBuffer.split(/\r?\n/);
    this.stdoutBuffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }

      let response: RpcResponse;
      try {
        response = JSON.parse(line) as RpcResponse;
      } catch {
        this.emitDiagnostic(`Invalid JSON from PowerShell bridge: ${this.truncate(line, 600)}`);
        continue;
      }

      const pending = this.pending.get(response.id);
      if (!pending) {
        this.emitDiagnostic(`Received response for unknown request id=${response.id}; ignoring`);
        continue;
      }

      this.pending.delete(response.id);
      clearTimeout(pending.timeoutHandle);
      const elapsedMs = Number((Date.now() - pending.startedAtMs).toFixed(3));
      this.emitDiagnostic(
        `Completed request id=${response.id} method=${pending.method} ok=${response.ok} elapsedMs=${elapsedMs} pendingAfter=${this.pending.size}`
      );
      pending.resolve(response);
    }
  }

  private pendingSnapshot(): string {
    if (this.pending.size === 0) {
      return "none";
    }
    return Array.from(this.pending.entries())
      .map(([id, request]) => `${id}:${request.method}`)
      .join(",");
  }

  private emitDiagnostic(message: string): void {
    const formatted = `[powershell-client ${new Date().toISOString()}] ${message}`;
    this.appendToStderrBuffer(`${formatted}\n`);
    this.emit("stderr", formatted);
  }

  private appendToStderrBuffer(message: string): void {
    this.stderrBuffer += message;
    if (this.stderrBuffer.length > STDERR_BUFFER_MAX_CHARS) {
      this.stderrBuffer = this.stderrBuffer.slice(-STDERR_BUFFER_MAX_CHARS);
    }
  }

  private truncate(value: string, maxLength: number): string {
    if (value.length <= maxLength) {
      return value;
    }
    return `${value.slice(0, maxLength)}...`;
  }
}

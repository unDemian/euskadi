import type { ExistingProjectTask, PlacementPlanItem, SummaryTask, TaskCandidate } from "@shared/types";
import { PowerShellJsonRpcClient } from "./powershell-client";

interface RpcOkResponse<T> {
  ok: true;
  data: T;
}

interface RpcErrorResponse {
  ok: false;
  code?: string;
  message?: string;
}

type RpcResponse<T> = RpcOkResponse<T> | RpcErrorResponse;

export class ProjectBridge {
  constructor(private readonly client: PowerShellJsonRpcClient) {}

  async healthPing(): Promise<{ ok: boolean; message?: string }> {
    const response = await this.client.request("health.ping");
    return {
      ok: response.ok,
      message: response.message
    };
  }

  async open(mppPath: string): Promise<void> {
    const response = await this.client.request("project.open", { mppPath });
    this.throwIfError(response, "project.open failed");
  }

  async scanStructure(): Promise<{ summaryTasks: SummaryTask[]; existingTasks: ExistingProjectTask[] }> {
    const response = (await this.client.request("project.scanStructure")) as RpcResponse<{
      summaryTasks: SummaryTask[];
      existingTasks: ExistingProjectTask[];
    }>;
    this.throwIfError(response, "project.scanStructure failed");
    return (response as RpcOkResponse<{ summaryTasks: SummaryTask[]; existingTasks: ExistingProjectTask[] }>).data;
  }

  async applyImport(tasks: TaskCandidate[], placementPlan: PlacementPlanItem[]): Promise<
    Array<{
      candidateId: string;
      action: "create" | "update" | "skip" | "error";
      projectTaskUid?: string;
      message: string;
    }>
  > {
    const response = (await this.client.request("project.applyImport", {
      tasks,
      placementPlan
    })) as RpcResponse<
      Array<{
        candidateId: string;
        action: "create" | "update" | "skip" | "error";
        projectTaskUid?: string;
        message: string;
      }>
    >;

    this.throwIfError(response, "project.applyImport failed");
    return (
      response as RpcOkResponse<
        Array<{
          candidateId: string;
          action: "create" | "update" | "skip" | "error";
          projectTaskUid?: string;
          message: string;
        }>
      >
    ).data;
  }

  async saveAndClose(): Promise<void> {
    const response = await this.client.request("project.saveAndClose");
    this.throwIfError(response, "project.saveAndClose failed");
  }

  async abort(): Promise<void> {
    await this.client.request("project.abort");
  }

  private throwIfError(response: { ok: boolean; code?: string; message?: string }, fallback: string): void {
    if (response.ok) {
      return;
    }
    const code = response.code ? `[${response.code}] ` : "";
    const message = response.message ?? fallback;
    throw new Error(`${code}${message}`);
  }
}

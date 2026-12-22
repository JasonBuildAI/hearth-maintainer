import type { JsonObject } from "./hearth-api.js";

export class MaintainerError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: JsonObject = {},
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "MaintainerError";
  }
}

export function errorCode(error: unknown): string {
  return error instanceof MaintainerError ? error.code : "MAINTAINER_INTERNAL_ERROR";
}

export function errorBody(error: unknown): { code: string; message: string; details?: JsonObject } {
  if (error instanceof MaintainerError) {
    return {
      code: error.code,
      message: error.message,
      ...(Object.keys(error.details).length ? { details: error.details } : {}),
    };
  }
  return {
    code: "MAINTAINER_INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error),
  };
}

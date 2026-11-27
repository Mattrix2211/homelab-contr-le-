import type { NextFunction, Request, Response } from "express";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: "not_found" });
}

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {

  console.error("[error]", req.method, req.path, err);
  const status = err?.status ?? 500;
  res.status(status).json({ error: err?.message ?? "internal_error" });
}

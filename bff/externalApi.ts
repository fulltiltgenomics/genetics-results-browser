import type { Response } from "express";

// keeps arbitrary text from being forwarded to an external API and cached
export const ENSEMBL_GENE_ID_RE = /^ENSG\d{11}$/;

/**
 * Answers a request whose call to an external API threw: an abort is the route's own timeout and
 * a 504, anything else a 502. `detail` stands in for the generic "unreachable" message when the
 * route knows what went wrong.
 */
export const sendExternalFailure = (
  res: Response,
  err: unknown,
  logTag: string,
  apiName: string,
  subject: string,
  detail?: string
): void => {
  const timedOut = (err as Error)?.name === "AbortError";
  console.error(`[bff] ${logTag} ${timedOut ? "timeout" : "error"} for ${subject}:`, err);
  res.status(timedOut ? 504 : 502).json({
    error: timedOut ? "gateway_timeout" : "bad_gateway",
    message: timedOut ? `${apiName} timed out` : (detail ?? `${apiName} unreachable`),
  });
};

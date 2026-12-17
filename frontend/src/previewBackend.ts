// The deployed system has no simulated backend: every call goes to the real API.
// (An offline click-through preview of the screens can be built separately by swapping this file at build time.)
export type PreviewReply = { ok: boolean; status: number; data: unknown };
export type PreviewBackend = (path: string, method: string, body: unknown, token: string | null) => Promise<PreviewReply>;
export const previewBackend: PreviewBackend | null = null;

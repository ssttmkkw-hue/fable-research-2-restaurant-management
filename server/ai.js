// 占位：下一步实现真实模型代理。当前永远报告"未启用"。
export function aiStatus() { return { enabled: false, provider: null, model: null, budget: 0 }; }
export async function handleAI() { return { status: 503, body: { ok: false, error: 'ai-disabled' } }; }

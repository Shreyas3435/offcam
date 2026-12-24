// One function, `ask(prompt) -> text`, over whichever model the owner has set up.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function readLlm(env = process.env) {
  const { LLM_API_KEY: key, LLM_MODEL: model, LLM_BASE_URL: base } = env;
  const provider = env.LLM_PROVIDER || (base ? 'openai' : key?.startsWith('sk-ant-') ? 'anthropic' : key ? 'openai' : '');
  if (!provider) return null;
  if (!['anthropic', 'openai'].includes(provider)) throw new Error('LLM_PROVIDER must be "anthropic" or "openai" (the second covers any OpenAI-compatible service)');
  if (!model) throw new Error('Set LLM_MODEL to the name of the model to use');
  if (provider === 'anthropic' && !key) throw new Error('Set LLM_API_KEY');
  return { provider, key, model, base: (base || (provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')).replace(/\/+$/, '') };
}

export function makeAsk(cfg, { wait = sleep } = {}) {
  const anthropic = cfg.provider === 'anthropic';
  return async function ask(prompt) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(cfg.base + (anthropic ? '/v1/messages' : '/chat/completions'), {
          method: 'POST', signal: AbortSignal.timeout(120_000),
          headers: { 'content-type': 'application/json', ...(anthropic ? { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' } : cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}) },
          body: JSON.stringify({ model: cfg.model, ...(anthropic ? { max_tokens: 6000 } : {}), messages: [{ role: 'user', content: prompt }] }),
        });
      } catch { if (attempt < 1) { await wait(800); continue; } throw new Error('Couldn’t reach the AI service. Check the connection and LLM_BASE_URL.'); }
      if ((res.status === 429 || res.status >= 500) && attempt < 2) { await wait(Math.min(15, Number(res.headers.get('retry-after')) || 1.5 * 2 ** attempt) * 1000); continue; }
      if (res.status === 401 || res.status === 403) throw new Error('The AI service refused the key. Check LLM_API_KEY.');
      if (res.status === 404) throw new Error(`The AI service doesn’t know the model “${cfg.model}”. Check LLM_MODEL.`);
      if (res.status === 429) throw new Error('The AI service says you’ve reached its limit. Wait a little and try again.');
      if (!res.ok) throw new Error(`The AI service answered with an error (${res.status}).`);
      const j = await res.json();
      const text = anthropic ? j.content?.filter((b) => b.type === 'text').map((b) => b.text).join('') : j.choices?.[0]?.message?.content;
      if (!text) throw new Error('The AI sent back nothing. Try again.');
      return text;
    }
  };
}

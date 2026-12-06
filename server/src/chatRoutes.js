// The chat route (rule 31): POST /api/chat + GET /api/chat/meta. The lab mounts these INSIDE the
// api router (mountChat receives the router) behind withWorkspace, so the chat sits behind the
// same Host/origin guards, the same 8 kB body limit and the same workspace middleware as every
// page route. Mock answers from the lab's own offline interpreter (chatMock.js), which runs the
// SAME exchanges and the SAME evaluateA2a the scenario buttons run. This lab's Real mode is
// RESERVED (config.js: no live data path), so there is no Real chat turn: the chat answers from
// the interpreter in every mode, and meta reports the agent as unconfigured-with-how-to without
// ever carrying a key value.
import { mockTurn } from './chatMock.js';
import { AGENT_LIMITS } from './chatAgent.js';

const ENV_PREFIX = 'A2ALAB';

export function mountChat(api, { getMode, env = process.env, castFor, registryFor, workspaces, observe, buildHops, newTrace, withWorkspace }) {
  const mode = () => (getMode ? getMode() : 'mock');
  api.get('/chat/meta', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    // Real is reserved in this lab: there is no live data path, so no key can turn the model on.
    // The how-to names the variable (the honest answer to "why is Real off"), never a value.
    res.json({
      mode: mode(),
      agent: { configured: false, model: null, reason: `This lab's Real mode is reserved (no live data path): ${ENV_PREFIX}_ANTHROPIC_API_KEY would only matter once a Real backend is wired. Mock chat needs no key.` },
      limits: { messageChars: AGENT_LIMITS.messageChars },
    });
  });

  api.post('/chat', withWorkspace((ws, req, res) => {
    const cast = castFor(req);
    const registry = registryFor(ws, req);
    const out = mockTurn({ message: req.body?.message }, {
      cast, registry, ws,
      record: (id, run) => workspaces.record(id, run),
      observe: (id, event) => observe(id, event),
      buildHops, newTrace: () => newTrace(req.headers.traceparent),
    });
    if (out.error) return res.status(out.error.status).json({ error: out.error.code, message: out.error.message });
    return res.json({ mode: 'mock', reply: out.reply, ...(out.run ? { run: out.run } : {}) });
  }));
}

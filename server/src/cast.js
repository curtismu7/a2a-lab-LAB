// {{token}} templating for the story data. customer.config.json (optional, git-ignored) overrides the default cast.
// Tokens are {{castBrand}}, {{castAgentId}}, {{castClientId}}, {{castHost}}. A test fails on any token the cast does not define.
import fs from 'node:fs';
import { scanHosts } from './safety.js';
import { AIRLINE } from './brand/airlineBrand.js';

const TOKEN = /\{\{(\w+)\}\}/g;
const MAX_CAST = 40;
const ID = /^[a-z0-9-]{1,40}$/;

// Every pack defines every token. castHandoff is the one-line example the story uses; castCard* and castSkill* are the Agent Card's
// display words. castSpecialist1/2, castTool and castScope are the lab's own mock identifiers (the registry seed, the token's act and
// scope, the tool the call dispatches): retail, health and finance keep the original names, airlines has its own.
const BANKING_CARD = {
  castSpecialist1: 'portfolio-specialist', castSpecialist2: 'wire-specialist', castTool: 'get_portfolio_summary', castScope: 'a2a:get_portfolio_summary',
  castSkill1Id: 'portfolio', castSkill2Id: 'wire',
  castCardName: 'Generalist Banking Agent', castCardDesc: 'Routes banking tasks to registered specialist sub-agents.',
  castSkill1: 'Portfolio summary', castSkill1Desc: 'Specialist: portfolio summary via the A2A gateway.',
  castSkill2: 'Wire support', castSkill2Desc: 'Specialist: wire-transfer support via the A2A gateway.',
};
export const VERTICALS = {
  airlines: {
    castBrand: AIRLINE.name, castAgentId: 'passenger-chat-agent', castClientId: 'passenger-chat-agent', castHost: AIRLINE.host,
    castHandoff: 'a passenger asks the assistant about a delayed flight, and the generalist hands the itinerary lookup to a specialist',
    castSpecialist1: 'itinerary-specialist', castSpecialist2: 'rebooking-specialist', castTool: 'get_itinerary_summary', castScope: 'a2a:get_itinerary_summary', castSkill1Id: 'itinerary', castSkill2Id: 'rebooking',
    castCardName: 'Generalist Travel Agent', castCardDesc: 'Routes passenger tasks to registered specialist sub-agents.',
    castSkill1: 'Itinerary summary', castSkill1Desc: 'Specialist: itinerary summary via the A2A gateway.',
    castSkill2: 'Rebooking support', castSkill2Desc: 'Specialist: rebooking support via the A2A gateway.',
  },
  retail: { castBrand: 'Northwind Retail', castAgentId: 'orders-agent', castClientId: 'orders-agent', castHost: 'northwind', castHandoff: 'a shopper asks the assistant about an order, and the generalist hands the order lookup to a specialist', ...BANKING_CARD },
  health: { castBrand: 'Contoso Health', castAgentId: 'claims-agent', castClientId: 'claims-agent', castHost: 'contoso', castHandoff: 'a member asks the assistant about a claim, and the generalist hands the claim lookup to a specialist', ...BANKING_CARD },
  finance: { castBrand: 'Fabrikam Bank', castAgentId: 'payments-agent', castClientId: 'payments-agent', castHost: 'fabrikam', castHandoff: 'a customer asks the assistant about their portfolio, and the generalist hands the summary to a specialist', ...BANKING_CARD },
};
export const DEFAULT_VERTICAL = 'airlines';
export const DEFAULT_CAST = VERTICALS[DEFAULT_VERTICAL];

export const unfilled = (text, cast) => [...String(text).matchAll(TOKEN)].map((m) => m[1]).filter((k) => !Object.hasOwn(cast, k));
export const fill = (text, cast) => String(text).replace(TOKEN, (m, k) => (Object.hasOwn(cast, k) ? cast[k] : m));
export function fillDeep(value, cast) {
  if (typeof value === 'string') return fill(value, cast);
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, cast));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, cast)]));
  return value;
}

// The Agent Card's display words for a cast (see agentCard in a2a.js).
export const cardFrom = (cast) => ({
  name: cast.castCardName, description: cast.castCardDesc,
  skills: [{ id: cast.castSkill1Id, name: cast.castSkill1, description: cast.castSkill1Desc }, { id: cast.castSkill2Id, name: cast.castSkill2, description: cast.castSkill2Desc }],
});

export const verticalFrom = (id) => (Object.hasOwn(VERTICALS, id) ? id : DEFAULT_VERTICAL);

// Only brand, agentId, clientId and host, as short plain strings; anything else in the file is ignored.
export function loadCast(file, vertical = DEFAULT_VERTICAL) {
  const cast = { ...VERTICALS[verticalFrom(vertical)] };
  if (!file) return cast;
  try {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [short, key] of [['brand', 'castBrand'], ['agentId', 'castAgentId'], ['clientId', 'castClientId'], ['host', 'castHost']]) {
      const v = cfg?.cast?.[short];
      if (typeof v !== 'string' || !v.trim()) continue;
      const clean = v.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ').trim().slice(0, MAX_CAST);
      if (/:\/\/|@/.test(clean) || scanHosts(clean).length) continue;
      if (short !== 'brand' && !ID.test(clean.toLowerCase())) continue;
      cast[key] = short === 'brand' ? clean : clean.toLowerCase();
    }
  } catch { /* no file or not JSON: the defaults */ }
  return cast;
}

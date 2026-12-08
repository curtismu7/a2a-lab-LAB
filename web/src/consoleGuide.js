// A2A's teaching data for the future shared Console. Inert examples are not run evidence.
export const A2A_CONSOLE_GUIDE = {
  title: "Delegated agent calls",
  summary: "Ask the generalist to involve a specialist. Token exchange preserves who is acting and for whom; the gateway checks the specialist and permitted scope before routing the A2A request—without sharing the user’s password.",
  steps: [
    { label: "You choose", text: "Choose a delegation, authorization or refusal scenario: it fills the prompt box and immediately submits it. A custom prompt waits for Send." },
    { label: "Agents discover", text: "The public Agent Card describes the specialist’s skills and endpoint; it does not grant permission." },
    { label: "Agents delegate", text: "RFC 8693 exchanges issue delegated tokens, preserving the user and nested actor chain." },
    { label: "Gateway decides", text: "The gateway checks the bearer, registry and permitted scope before returning or refusing the specialist call." },
  ],
  apis: [
    { term: "Agent Card · Discover the specialist", description: "The caller reads the specialist’s public identity, skills and A2A endpoint. Discovery is not tool authorization.", example: "GET https://specialist.example/.well-known/agent-card.json" },
    { term: "PingOne sign-in · Authorize the user", description: "The user signs in through PingOne authorization code with PKCE S256 and response_mode=pi.flow. The server receives a short-lived code; the browser never supplies a user password or pasted bearer token.", example: "GET https://idp.example/as/authorize?response_type=code&response_mode=pi.flow&code_challenge=EXAMPLE&code_challenge_method=S256&state=EXAMPLE" },
    { term: "Client credentials · Identify the agent", description: "The agent authenticates with its own client credentials to obtain an actor token for exchange. The client secret stays on the server.", example: "POST https://idp.example/as/token\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=client_credentials&audience=a2a-gateway" },
    { term: "Token exchange #1 · Act through the generalist", description: "The generalist exchanges the signed-in user’s access token for a delegated token, retaining the user as subject and the generalist as actor (RFC 8693).", example: "POST https://idp.example/as/token\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=urn:ietf:params:oauth:grant-type:token-exchange&subject_token=<example-user-token>&subject_token_type=urn:ietf:params:oauth:token-type:access_token&requested_token_type=urn:ietf:params:oauth:token-type:access_token&audience=a2a-gateway" },
    { term: "Token exchange #2 · Preserve the actor chain", description: "The specialist exchanges the generalist’s delegated token for its own token. The chain records the specialist acting through the generalist for the original user.", example: "POST https://idp.example/as/token\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=urn:ietf:params:oauth:grant-type:token-exchange&subject_token=<example-generalists-delegated-token>&subject_token_type=urn:ietf:params:oauth:token-type:access_token&audience=a2a-gateway" },
    { term: "Agent registry · Recognize who acts", description: "The gateway checks whether the specialist’s agent identity is registered. Acting for the same user does not make an unregistered agent eligible to route.", example: "GET https://registry.example/agents/specialist" },
    { term: "Access token · Carry delegated permission", description: "The specialist presents its delegated bearer. Subject, actor chain, audience and scope are evidence only after the run returns them; example credentials remain placeholders.", example: "GET https://gateway.example/a2a\nAuthorization: Bearer <example-specialists-delegated-token>" },
    { term: "A2A message/send · Return the decision", description: "The gateway receives the A2A call with the delegated bearer. Its returned response determines whether the call was routed or refused; this static example asserts no verdict.", example: "POST https://gateway.example/a2a\nContent-Type: application/json\nAuthorization: Bearer <example-specialists-delegated-token>\n\n{\"jsonrpc\":\"2.0\",\"method\":\"message/send\",\"id\":\"EXAMPLE\",\"params\":{\"message\":{\"role\":\"user\",\"parts\":[{\"kind\":\"text\",\"text\":\"EXAMPLE\"}]}}}" },
  ],
  modeNote: {
    mock: "Mock requests, tokens and decisions are simulated by this lab; nothing is a live product-log record.",
    real: "Real evidence is the configured issuer or gateway's upstream response, not a product-log read. Bearer values remain server-side.",
  },
  help: { href: "#gate", label: "More about A2A" },
};

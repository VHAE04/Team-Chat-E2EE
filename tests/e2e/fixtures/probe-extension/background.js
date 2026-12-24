// Answers like the real background does, so that TeamsUser.rpc() can be tested.
chrome.runtime.onMessage.addListener((request, _sender, reply) => {
  if (request.method === 'state.get') reply({ ok: true, value: { identity: null, conversations: [], preferences: { codeBlock: true } } });
  else reply({ ok: false, code: 'FORBIDDEN' });
});

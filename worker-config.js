// Shared by add.html and index.html so the Worker URL/key only need to be filled in once,
// in one committed file, instead of duplicated per page. Ships empty on purpose — both
// pages check for this being unconfigured and disable their write features harmlessly
// until it's filled in. See worker/README.md for deployment steps.
//
// This key is committed to a public repo, so it's public. What actually guards writes is Face
// ID (family-auth.js and worker/auth.mjs): the Worker refuses any change without a session from
// a device unlocked with a registered passkey. Git history stays the safety net: every write is
// a commit, so anything unwanted is one `git revert` away.
const WORKER = {
  url: 'https://game-tracker-admin.jonny-wilczynski.workers.dev',
  key: '0d463ff6987e6bb655092bfd89a8f4d3',
};

// Every write sends these: the public key plus this device's Face ID session, if it has one.
WORKER.headers = function () {
  var h = { 'Content-Type': 'application/json', 'X-Sync-Key': WORKER.key };
  return typeof FamilyAuth !== 'undefined' ? FamilyAuth.headers(h) : h;
};
// Pages that load family-auth.js get the unlock pill; a 'familyauth' event (detail: true/false)
// tells them when editing turns on or off.
if (typeof FamilyAuth !== 'undefined' && WORKER.url) {
  FamilyAuth.init({ worker: WORKER.url, site: 'games', onChange: function (on) {
    document.dispatchEvent(new CustomEvent('familyauth', { detail: on }));
  } });
}

# Full Orbit web runners

## Live Testnet

The public purchase button uses `live-server.mjs` with the same tested
product checkout, prebuilt Rust CLI and Bazaar example, and frozen Node
dependencies. Each successful request settles one five-NCPT Testnet
transfer through the pinned x402 exact facilitator and delivers one
credit to its unique order. A prepared, unique Groth16 proof and owner
approval bind each payer to the token, recipient, amount and network.

In addition to `NC_FULL_ORBIT_RELEASE_DIR`, `NC_FULL_ORBIT_COMMIT` and
`NC_FULL_ORBIT_MODEL`, provide absolute paths for
`NC_FULL_ORBIT_CLI`, `NC_FULL_ORBIT_BAZAAR_BIN`,
`NC_FULL_ORBIT_POOL`, `NC_FULL_ORBIT_LIVE_JOURNAL` and
`NC_FULL_ORBIT_LIVE_SOCKET`. Set `NC_FULL_ORBIT_LIVE_FEE_CAP` to the
operator-approved maximum total transfer fee in stroops.

The operator-owned manifest contains schemaVersion 1, network
`stellar:testnet`, maximumFee, and slots with payer, payerSalt,
validUntil, and each payer's public proof. Replace the manifest atomically
to add new prepared payers. Never place private witnesses, owner credentials
or wallet secrets in the manifest. The service uses a fresh in-memory
Testnet fee sponsor funded through Friendbot. It has no owner key.
Keep the SQLite journal across service restarts to preserve claimed payers,
the submitted hash, and credit delivery. A recorded uncertain hash can be
reconciled through the receipt endpoint without signing or resubmitting.

Run the live service as an unprivileged user with a restricted filesystem
and its own Unix socket. It needs Testnet network access. Route
`/api/full-orbit/live/` to that socket before the existing offline route.
The only write route accepts a bodyless, same-origin POST at
`/api/full-orbit/live/run`. The response contains a run ID. The browser
polls `/api/full-orbit/live/receipt/<run-id>` and the response exposes
confirmed evidence or the current pending status. GET
`/api/full-orbit/live/status` reports availability. The live runner
serializes payments and applies a short global cooldown. Available payers
can be replenished by the operator without a site redeploy.

## Offline reproduction

The website's `/full-orbit` page uses a fixed, server-side offline run of
the public NeuroChain DSL Stellar Full Orbit demo. The worker first checks
the real Stellar ONNX model and its exact typed call, then invokes the
existing Soroban, policy, Groth16, x402 and Bazaar demo functions. The local
settlement is simulated. The saved 19 December Testnet receipt is verified
separately by the existing receipt checker.

The service needs a previously built and tested Linux checkout of the
[Stellar product repository](https://github.com/stellarzerolab/Neurochain-DSL-Stellar),
its locked Cargo and pnpm dependencies, a compatible Node.js, and the Stellar
model. Build and verify the checkout with its Full Orbit README instructions.

Configure these environment variables for the web runner:

- `NC_FULL_ORBIT_RELEASE_DIR` absolute path of the verified product checkout.
- `NC_FULL_ORBIT_COMMIT` full Git commit SHA.
- `NC_FULL_ORBIT_MODEL` absolute path of the Stellar ONNX model.
- `NC_FULL_ORBIT_SOCKET` absolute path of a Unix-domain socket in a dedicated
  runtime directory. The web server's group must have access to that socket.
- `PATH`, `HOME`, `CARGO_HOME` and `RUSTUP_HOME` for the installed tools and
  the locked dependency caches.

Run `node full-orbit-server/server.mjs` as an unprivileged user in a service
with its own private network namespace and restricted filesystem access.
The worker also uses `unshare -Urn` and verifies that the namespace contains
only loopback. The server communicates with the reverse proxy via the Unix
socket. It accepts a bodyless POST at `/api/full-orbit/run` and a read-only
GET at `/api/full-orbit/status`. Concurrent runs are rejected, and an
unsuccessful or incomplete verification returns an error. The browser
renders the validated worker result after a successful run.

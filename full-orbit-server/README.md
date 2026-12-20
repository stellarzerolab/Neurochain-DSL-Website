# Full Orbit web runner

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

# Trusted Proxy & Deployment Prerequisites

- **Status:** Documentation only. No implementation. Owner deployment decision recorded 2026-12-21 (ODR-D01, Variant B).
- **Subject:** `trust proxy` configuration in XDealer Namangan single-instance MVP pilot.
- **Sources:** Tasks 02.34, 02.35 and 02.36 audits; `OWNER_DECISION_REGISTER.md` (`ODR-R01`…`ODR-R07`); `docs/infrastructure/DEPLOYMENT.md`, `DOCKER.md`, `ENVIRONMENT_VARIABLES.md`; `apps/api/src/` source.
- **This document does not:** select a deployment variant, set any IP, CIDR or hop count, create Nginx or Docker configuration, or enable `trust proxy`.

## A. Executive verdict

- Deployment architecture: **DECIDED — Variant B (Docker Compose with Nginx and API)** (ODR-D01, 2026-12-21).
- `trust proxy`: **NOT READY FOR IMPLEMENTATION**.
- Rate limiter: **not implemented**. Approved limits exist as policy only (`ODR-R04`).
- `ODR-R06` requirements are **not met** (see §F for the exact per-item status; item 2 is a prohibition, not an implementation control).
- Enabling `trust proxy` now is dangerous:
  - No real topology is documented, so the trusted peer is unknown.
  - No exact trusted proxy IP/CIDR is known.
  - The API origin protection against direct external access is not verified.
  - `req.ip` behavior in the real topology is not verified.
  - IPv4-mapped IPv6 normalization is not designed or implemented.
  - Hop count must not be guessed.
  - Forged-header tests have not been run in the real topology.

Previous audit data is recorded as audit findings. It is not a new live test result.

## B. Evidence and provenance

Every material statement in this document has one of these labels:

| Label | Meaning |
|---|---|
| Repository fact | Seen directly in the repository in a read-only check. |
| Previous audit finding | Recorded in the Task 02.34, 02.35 or 02.36 report. No app or runtime was started for those audits. |
| Technical inference | A technical conclusion from the facts above. |
| Owner-approved decision | Approved by the Owner in `OWNER_DECISION_REGISTER.md`. |
| Unresolved input | Not yet known. No value is invented here. |

Repository facts used here:

- There is no `trust proxy` setting and no trust-proxy environment key in the API (`apps/api/src/app.factory.ts`, `apps/api/src/config/env.ts`; 10 runtime keys only).
- No app code reads `req.ip`, `req.ips`, `req.socket.remoteAddress`, `req.hostname`, `req.protocol`, `req.secure`, `X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto` or `Forwarded` (Task 02.36 search of `apps/api/src/`).
- No Dockerfile, Compose file, Nginx configuration or deploy script exists in the repository. `DEPLOYMENT.md` marks Compose `[PROPOSED]`. `DOCKER.md` is a proposed local outline (its `"4000:4000"` port publish is a local example, not a production decision).
- Target topology in `DEPLOYMENT.md` §2 is a proposal: Ubuntu + Nginx + Docker, one server. It is not evidence of a real server.
- Installed framework code is Express 5.3.0 (transitive via NestJS). The app does not call `app.set('trust proxy', ...)`.

## C. Network and trust boundaries

These are different things. Do not mix them.

1. **TCP socket peer** — `req.socket.remoteAddress`.
   - This is the address of the other end of the TCP connection to the API process.
   - `trust proxy` **does not change** this value.
   - It is the only peer identity that comes from the transport layer, not from a header.
   - Previous audit finding (02.36): the app does not read it today.

2. **HTTP `X-Forwarded-For` chain**.
   - Proxies may add client addresses to this header. Each proxy typically appends the address it saw.
   - Any client can send this header directly. The header is trustworthy only if every hop that wrote it is trusted.
   - Docker NAT / port publishing changes the TCP peer address. It does not add an HTTP proxy hop and does not write `X-Forwarded-For` (Task 02.34 correction).

3. **Express `trust proxy`**.
   - A setting that controls how Express computes `req.ip` and other forwarded-header-based values from the socket peer and the forwarded headers.
   - Default (not set): headers are ignored; `req.ip` is the socket peer.
   - `true`: trusts the left-most `X-Forwarded-For` entry. **Prohibited by `ODR-R06` item 2.**
   - A number `n`: trusts `n` hops from the right. Risky without measured topology (Task 02.34).
   - An exact IP/CIDR list: walks from the socket peer leftwards while hops are trusted; first untrusted address is `req.ip`. This matches `ODR-R06` item 1 in principle, but no value is selected here.
   - When trust is enabled, `req.hostname` can come from `X-Forwarded-Host`, `req.protocol` from `X-Forwarded-Proto`, and `req.secure` is derived from the protocol (Task 02.36, Express 5 official behavior).

4. **`req.ip` and `req.ips`**.
   - `req.ip` is the computed client address. `req.ips` is the trusted chain Express derived.
   - Both depend on the `trust proxy` setting and on the socket peer.
   - No consumer exists today: no limiter, no audit log uses them (Task 02.36).
   - `req.ip` behavior in the real topology is **NOT VERIFIED**.

5. **Docker bridge network and NAT**.
   - Containers on a bridge network reach each other by container address.
   - Published ports change the TCP peer seen by the container (host/NAT address rules apply).
   - Unpublished container ports are still reachable from the Docker host and from containers on the same network (see §E).

6. **Nginx proxy**.
   - Nginx is the public entry point in the target design.
   - Nginx must overwrite client-supplied forwarded headers (see §G).
   - Nginx writes headers; it does not authenticate the API. The API still needs its own boundary.

7. **Docker host and host administrator**.
   - The Docker host and anyone with host administrator or Docker control rights can reach containers and can change networks.
   - This actor is **inside** the trust boundary by necessity. This is an assumption that needs Owner confirmation (see §H); it is not proven by the repository.
   - A static container IP does not prove that the Nginx process is the sender (Task 02.35 correction).

Trust boundary rule (technical inference): the `trust proxy` decision must be made from the socket peer **before** forwarded headers are processed. Hop-count-only trust is not preferred; an exact peer/subnet is preferred (Task 02.34).

## D. Deployment options

Variant B is selected by Owner decision ODR-D01 (2026-12-21). Options A and C are not selected. The choice is no longer open; remaining work is Operations verification.

### Option A — Host Nginx + Docker API

- Nginx runs on the host. API runs in a Docker container.
- **Trust boundary:** Nginx process on the host; Docker host is inside the boundary.
- **Direct paths to API:** host processes can reach an unpublished container port via the bridge address; containers on the same network can reach it. External hosts cannot if the port is not published and the firewall is correct — not verified.
- **Forged-header risk:** a local process or same-network container that can reach the API port can send forged forwarded headers. Protection depends on network membership rules, not on the header.
- **TCP peer:** expected to be a host/bridge address as seen by the container. Must be measured in the real environment. Do not assume loopback.
- **Operational controls needed:** API port not published to external interfaces; firewall rules; network membership limited to Nginx + API; documented host administrator set.
- **Not proven today:** host Nginx existence, port publishing, firewall, measured peer address, CIDR, hop count.

### Option B — Docker Compose Nginx + API

- Nginx and API both run as containers (Task 02.35 assessed this boundary).
- **Trust boundary:** Nginx container, API container, and the Docker host that manages them.
- **Direct paths to API:** Docker host can reach unpublished ports via bridge IPs; other containers on the same network can reach the API port. A dedicated proxy network can limit container membership to Nginx + API. External hosts are blocked only if no port is published and firewall rules are correct.
- **Forged-header risk:** any container on the API network can forge forwarded headers. Membership control is the control; the header itself is not proof.
- **TCP peer:** container-network peer address of the Nginx container as seen by the API. Must be measured. A static container IP is a network address, not process identity proof.
- **Operational controls needed:** dedicated proxy network with only Nginx + API; no published API port; Compose file reviewed; Docker host administrators named.
- **Not proven today:** no Compose file, no network, no subnet, no measured peer, no CIDR. Task 02.35 verdict was `PASS WITH ISSUES — Option B boundary accurately assessed` (assessment only, nothing deployed).

### Option C — Host Nginx + host API

- Nginx and API both run directly on the host.
- **Trust boundary:** host processes. Loopback may be involved if the API binds to loopback only.
- **Direct paths to API:** local processes. External access depends on the bind address and firewall. Loopback `127.0.0.1` is a common network address; it is not exclusive identity of the Nginx process (Task 02.34 correction).
- **Forged-header risk:** any local process that can connect to the API can forge forwarded headers. Loopback does not authenticate the sender.
- **TCP peer:** must be measured; do not assume `127.0.0.1` proves Nginx.
- **Operational controls needed:** API binds to loopback or a protected interface only; firewall; local process/userset control.
- **Not proven today:** no host deployment exists in the repository; bind address in production, firewall and peer are unknown.

Common to all options: the exact trusted IP/CIDR, real hop count and measured socket peer are unresolved inputs. No value is given in this document.

## E. Docker-specific security boundary

- Unpublished bridge-container ports **are reachable from the Docker host** (via the container bridge address).
- Other containers on the same bridge network **can reach** those ports.
- External hosts and containers on other networks cannot reach an unpublished port. This is the limit of the protection.
- A dedicated proxy network can limit **container** membership to Nginx + API. It does not automatically separate the Docker host.
- A host administrator, or a person with Docker control rights, is **inside** the trust boundary.
- A static container IP is **not** independent proof of process identity or of being the trusted proxy.
- Docker NAT / port publishing changes the TCP peer address. It does not add an HTTP proxy hop or an `X-Forwarded-For` entry.

Sources: Task 02.35 (official Docker documentation checked there); Task 02.34 corrections. These are documentation findings, not live tests in this repository.

## F. ODR-R06 reconciliation

Owner-approved decision `ODR-R06` (approved 2026-12-13, `OWNER_DECISION_REGISTER.md` lines 871–893). The seven conditions:

1. Trust only the exact trusted proxy IP/CIDR.
2. A blanket `trust proxy = true` is prohibited.
3. Nginx safely overwrites `X-Forwarded-For`.
4. The API origin must not be directly reachable from an external network.
5. `req.ip` is verified by an integration test in the real Docker/Nginx/API topology.
6. IPv4-mapped IPv6 addresses are normalized before use.
7. Proxy hop count comes from the actual topology; it is never guessed.

Status correction: item 2 is a **prohibition**. Because `trust proxy` is not set today, this prohibition is **not violated**. It must not be counted the same way as the six operational requirements. The earlier phrase "0/7 complete" must not be repeated without this context.

| # | Requirement | Status | Reason |
|---|---|---|---|
| 1 | Exact trusted proxy IP/CIDR only | **Blocked** | No topology, no measured peer, no CIDR known. No setting exists. |
| 2 | Blanket `trust proxy = true` prohibited | **Not violated but not an implementation control** | No `trust proxy` setting exists in the app today. Nothing to violate yet. This status does not satisfy the other six items. |
| 3 | Nginx safely overwrites `X-Forwarded-For` | **Not verified** | No Nginx configuration exists in the repository. |
| 4 | API origin not directly reachable externally | **Not verified** | No deployment, port publishing or firewall evidence exists. |
| 5 | `req.ip` tested in real topology | **Blocked** | No real topology exists; no test was run (Tasks 02.32–02.36: app not started). |
| 6 | IPv4-mapped IPv6 normalized | **Blocked** | Not designed, not implemented, no consumer exists. |
| 7 | Hop count from real topology, never guessed | **Blocked** | Real topology and hop count are unknown. |

`ODR-R06` is therefore **not satisfied** as an implementation. Item 2's "not violated" status changes nothing about readiness.

## G. Forwarded-header policy

Technical recommendations for Nginx, written for the future implementation task. Except `X-Forwarded-For` (item 3 of `ODR-R06`), these are **not** Owner-approved decisions. Do not mix them with `ODR-R06`.

- **`X-Forwarded-For`** — Owner requirement (`ODR-R06` item 3): Nginx must overwrite/safely rewrite this header. Client-supplied values are not trusted.
- **`X-Forwarded-Host`** — Technical recommendation: overwrite with the expected public host or strip the client-supplied value. Reason: when trust is enabled, Express derives `req.hostname` from it. Not an Owner decision.
- **`X-Forwarded-Proto`** — Technical recommendation: set from the real scheme Nginx terminated, or strip client-supplied values. Reason: Express derives `req.protocol` and `req.secure` from it. Not an Owner decision.
- **`Forwarded`** (RFC 7239) — Technical recommendation: strip it at Nginx unless a later task explicitly designs for it. The app does not read it today. Not an Owner decision.
- **`Host`** — Technical recommendation: Nginx should pass/validate the expected public host. `req.hostname` parsing depends on host handling when trust is enabled.

Current app state (Task 02.36): affected Express values are `req.ip`, `req.ips`, `req.hostname`, `req.host`, `req.subdomains`, `req.protocol`, `req.secure`. None is read by app code today, so there is no current consumer to break — and no current benefit either.

## H. Owner inputs vs Operations inputs

### Owner inputs

- Select and approve the deployment variant (A, B or C). **Resolved: Variant B (ODR-D01, 2026-12-21).**
- Confirm or reject the assumption: the Docker host and host administrators are inside the trust boundary (Tasks 02.35 Paths D/E). **Accepted by ODR-D01 (2026-12-21).**
- Confirm or reject: proxy-network membership is limited to Nginx + API only. **Accepted by ODR-D01 (2026-12-21).**
- Any further business or security decision, recorded as a separate question if needed. No new Owner decision is created by this document.

### Operations inputs

- Real server and deployment topology (VPS/host, OS, access model).
- Docker Engine version and network configuration (if Docker is used).
- Where Nginx runs: host or container.
- API port exposure and firewall rules.
- Real TCP peer address between Nginx and API, measured in the real environment.
- Exact CIDR and, if needed, real hop count.
- TLS termination point; DNS/TLS owner.
- Deployment, firewall and backup owners; staging allocation.

No unresolved value above is invented in this document.

## I. Implementation prerequisites

Ordered checklist. All items must pass before a separate implementation task may enable `trust proxy`.

1. Deployment variant is approved by Owner/Operations.
2. Owner and Operations trust-boundary assumptions are recorded (Docker host + host administrators inside the boundary; proxy-network membership rule).
3. Real Nginx/API topology is documented.
4. API origin protection from direct external access is verified (port publishing + firewall evidence).
5. TCP peer address is measured in the real environment.
6. Exact trusted proxy IP/CIDR is determined from item 5.
7. IPv4-mapped IPv6 normalization is designed.
8. Forwarded-header policy is defined (see §G; items beyond `X-Forwarded-For` need their own approval path, they are not `ODR-R06`).
9. Forged-header tests are designed and later run in the chosen topology (the six tests from Task 02.35 §4 are the starting set; none has been run).
10. `req.ip` and `req.ips` are verified in the real topology.
11. Rate-limiter integration and identity model are checked (approved limits `ODR-R04`; limiter not implemented yet).
12. Results are reviewed, and a separate implementation task is explicitly authorized.

Until item 12, `trust proxy` stays unset. This is the safe state: Express default ignores forwarded headers.

## J. What this document does not change

- No source code, Nginx, Docker, Compose, env schema, tests or dependencies were changed.
- `OWNER_DECISION_REGISTER.md`, ADRs and Owner decisions were not changed.
- No ADR is marked `Accepted`. No new Owner decision is created.
- Rate limiting remains approved policy, not implemented runtime (`ODR-R01` single-instance pilot; `ODR-R05` Nginx edge + API identity-aware limiting; `ODR-R07` HTTP 429 contract).

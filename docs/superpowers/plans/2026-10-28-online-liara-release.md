# Online Liara release plan — 2026-10-28

> For agentic workers: use superpowers:subagent-driven-development task by task.

Goal: publish the already reviewed six-path candidate and unpublished payroll96, without disabling production or restarting the old image.

Architecture: retain Liara old ready instance through build/readiness, require same local ext4 kernel during overlapping SQLite access, verify fresh full backup and all candidate hashes, apply reviewed backward-compatible migrations without pretending maintenance. Fail before mutation if any prerequisite is unknown. A provider failure must leave current application serving.

Global constraints: owner explicitly reconfirmed no downtime; no new paid resources; no replacing factory data/BOMs or raw stock snapshot; preserve all existing work; no maintenance publisher bypass.

- [ ] Task 1: implement and test an immutable online startup permit. Before SQLite open verify prepared candidate hashes, environment, same kernel and local filesystem. Accepted receipt is written by publisher only after actual new live acceptance; future solo restarts then use normal RWO storage contract. No generic bypass env.
- [ ] Task 2: fresh optimistic consistent full backup while live. Same readonly connection PRAGMA data_version before/after and full object digest manifests before/snapshot/after must agree. Any write rejects this attempt. Encrypt/upload/download/independent restore before proceeding; no cleanup of existing backups beyond existing retention.
- [ ] Task 3: independently inspect supported provider zero-downtime setting and quota/readiness behavior. Do not invent API mutations. Build first, enable confirmed setting, online migration explicit permit with exact old schema preconditions, bounded lock time; start candidate only after backup/host proof.
- [ ] Task 4: simulate deploy rejection and startup guard errors, real SQLite concurrent-writer tests, independent safety review; package version 0.22.97 and reviewed commit. Deploy with no disabled flag or old-image restart. Probe old/new continuously, verify public UI/assets/private host hashes, schema integrity and roles. Persist acceptance, update Beads and Persian release report.

Decision: Tehran cardex uses counted packaging/finished-goods events without double counting; new 14.7 work follows this release, not part of active BOM replacement.

## Superseding owner ruling — one-release maintenance authorization

Owner explicitly allowed temporary downtime for THIS release after declining the need for an upgrade. Do not upgrade provider plan. Native-online draft is preserved in ignored output/online-protocol-wip-20261028, not included in active release. Continue existing reviewed maintenance protocol with an exact 0.22.97 one-off CLI authorization, fresh independently restored backup and fail-closed pre-code recovery. General online-only default remains unchanged. Cardex14.7 follows acceptedrelease.

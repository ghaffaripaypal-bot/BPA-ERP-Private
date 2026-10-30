# Independent review — logical object preservation

Limited approval of the reviewed operator-only change. The independently restored backup and live store are compared by active object key, body digest and size, etag, uploaded instant, and canonical HTTP/custom metadata. Internal blob and version UUIDs are excluded only from this backup equivalence. FileBucket backup re-creates these UUIDs, so their physical equality across independent stores is not a valid requirement.

The live physical digest remains independently captured before deployment and compared after candidate startup; rollback still compares physical trees before and after code deployment, covering orphan blobs and ref files. The new logical probe reads filesystem data without FileBucket.list/init, validates active ref identity, safe blob names, size and digest, and rejects symlinks or invalid referenced files. Physical and logical snapshots are both checked for stability inside the remote probe.

Focused offline test `node --test output/release-0240/logical-object-preservation.offline.test.mjs`: 7 passed, 0 failed. The budget test exercises both generated probes using a fixture projection when actual intent evidence is absent; the unchanged 7000-byte guard must still be applied to exact real commands and backup inputs before dispatch.

This review covers only the three tracked operator helpers and new offline test/report. It does not establish current production data, successful backup or restore, provider admission, actual release, or live acceptance. No production phase, network, private database or host was accessed during this review.

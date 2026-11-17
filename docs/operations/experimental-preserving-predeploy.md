# Experimental: preserving predeployment backups

Status: research prototype only; DO NOT merge into or run for a production release. The explicit 0.41.23 preserving option is guarded by `assertScratchBound()`, which always fails. It is checked locally before maintenance and again remotely. The ordinary release option is unchanged; it is NOT made safer by this experiment.

The preserving-upload prototype checks the actual encrypted size against `statfs` and a configurable reserve, creates unique `.incomplete-*` files, and never unlinks anything in its own success or failure paths. On Linux it anchors operations to an opened directory descriptor, requires a different mount device, and uses exclusive and no-follow flags. Uploads use hard links to publish complete data and metadata. Prior files are not intentionally renamed, overwritten, or removed. A write failure leaves incomplete files. Successful operations also leave extra hard links deliberately; these can retain storage after an ordinary future retention operation. No cleanup procedure has been approved or executed.

Synthetic local Windows tests cover prior objects, replay, concurrent destination creation, capacity drop, partial ENOSPC, and a real SQLite-plus-object encrypted backup/download/restore. They do not exercise the Linux directory-descriptor implementation. Real Linux tests, independent review and a rehearsal on an isolated Linux copy are required; passing Windows tests does not establish production readiness.

Critical gaps:

- A proven bound and enforced limit for simultaneous snapshot, temporary tar/gzip, encrypted archive, downloaded archive, decrypted tar and restored files are not implemented. Enumerating frozen SQLite pages and referenced blob sizes, manifest and filesystem overhead, tar block overhead and a proven gzip/encryption bound may provide a bound, but source consistency and all write limits remain to be proved. The 20 GiB current restore entry limit is not evidence that this project requires 20 GiB; 5.2 GiB might suffice, but that is unverified.
- Maintenance and a 90-second drain do not independently prove all processes stopped writing, and the locally constructed `OperationBarrier` does not coordinate unrelated processes.
- Failure information is emitted as `BPA_BACKUP_FAILURE` but the current remote executor only parses `BPA_RELEASE_RESULT`; durable failure receipt capture is not implemented.
- Linux mount and directory swap races, hard-link behavior, fsync durability, statfs behavior, partial metadata publishing, reservation under concurrent disk consumers, replay, and ENOSPC need actual Linux tests. Capacity checks are not storage reservations: another consumer can consume space between checks.
- The remote upload currently checks capacity before returning, not yet after download and restoration immediately before the final receipt. Scratch-space checks before every backup phase are not implemented.
- Separate Liara mounts are not proof of an independent provider-level failure domain. Restore viability on an independently isolated system is not established by synthetic tests.

No production command, maintenance, backup, retention, deletion, or deployment was run as part of this experiment.

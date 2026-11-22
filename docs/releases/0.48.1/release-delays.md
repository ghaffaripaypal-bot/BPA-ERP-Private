# 0.48.1 release notes: delay causes

The first focused gate, from `v0.48.0` to `ecca7414`, stopped in unit tests before any browser file ran. Resume needs a green unit tap and a browser summary, so the focused gate has to run again.

1. The release clone had not installed `deployment/node-host` dependencies, so `tar` and `sharp` were missing.
2. `tests/node-host-backup.test.mjs` compared the push schema to `drizzle/0078_web_push.sql` without ignoring Windows CRLF.
3. Purchase delay reads now embed the approver check, which names `factory_users`. The delay fixtures had no such table.
4. `report-performance-day` opened the report calendar on the current month. On 1 Azar 1405, day 3 is no longer 3 Aban, so the held request never arrived. The test now moves that calendar to Aban 1405 before choosing the day.

# Rolling switch allowance

## External database migration

- [ ] Establish an authenticated connection to the destination database (blocked: saved DATABASE_URL was rejected, including after secure replacement)
- [ ] Apply the existing schema to the destination through a supported migration path
- [ ] Restore the four supplied keys as User 1–4 without inventing original expiration dates or device bindings
- [ ] Connect browser sign-in, authenticated server calls and all licensing endpoints to the destination together
- [ ] Verify desktop/mobile sign-in, licensing and switch protections, then publish to the existing URL

Do not change the current connection or publish an incomplete migration. Preserve the original database, LICENSE_ENCRYPTION_KEY and ADMIN_API_KEY.

- [x] Add atomic rolling-window quota storage and secured database functions
- [x] Add verification, consumption, rollback and M2M admin endpoints
- [x] Add create/edit allowance fields, usage display and cooldown reset
- [ ] Verify quota, authorization, concurrency and existing license actions
- [x] Configure shared admin/Worker secret (requires secure user entry)

# Rolling switch allowance

## External database migration

- [x] Establish an authenticated connection to the destination database (port 6543)
- [x] Rebuild the destination from drizzle/migrations 0000-0011 (the earlier hand-written script did not match) and lock down access grants
- [x] Restore the four supplied keys as User 1-4 (placeholders: paid, 1 year from first activation, 1 device, 2 switches; not yet activated)
- [x] Connect browser sign-in, authenticated server calls and all licensing endpoints to the destination together
- [x] Verify licensing endpoints and desktop/mobile sign-in page against the destination
- [x] Publish to the existing URL and confirm the live licensing check
- [ ] Owner creates the first administrator account on the live site (waits on the owner; needs email confirmation)

Preserve the original database, LICENSE_ENCRYPTION_KEY and ADMIN_API_KEY.

- [x] Add atomic rolling-window quota storage and secured database functions
- [x] Add verification, consumption, rollback and M2M admin endpoints
- [x] Add create/edit allowance fields, usage display and cooldown reset
- [ ] Verify quota, authorization, concurrency and existing license actions
- [x] Configure shared admin/Worker secret (requires secure user entry)

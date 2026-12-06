# Phase 2C account security

## Implemented safeguards
- Email/password sign-in, signup confirmation, password visibility and bounded input validation.
- Public recovery page accepts a service-confirmed recovery session, not an arbitrary signed-in session with a fabricated URL marker.
- One shared authentication subscriber; server-validated route gate; private query cancellation and clearing before sign-out; account preferences reset on identity changes.
- Cloud-backed profile, theme, daily cycles, and Today learning records. Browser storage holds theme only (apart from the authentication client's supported session storage).
- All 13 application tables have RLS. Shared dictionary is read-only for authenticated users. Daily statistics are derived by restricted trigger functions, not user-editable.
- Owner policies and composite foreign keys protect session data and phrase reviews. Correction-source validation verifies submission ownership. Additional triggers validate word ownership, matching session/step relationships, text lengths, and profile avatar paths.
- Private avatar storage accepts owner-folder access only and caps uploads at 2 MB. The app accepts decodable JPEG, PNG and WebP images, not SVG uploads.

## Verification and limits
- Database policies, constraints, trigger definitions and function grants were inspected on the connected database; linter reports no issues.
- Automated authentication logic tests cover redirects, input validation, confirmation-pending sessions, recovery sessions, reset destination and logout ordering.
- Real authenticated, cross-user mutation and delivered-email recovery tests require accounts. This remixed database currently has no auth users, so those end-to-end checks remain blocked.
- Email/password is enabled. Confirmation behavior remains controlled by hosted configuration; no automatic confirmation was enabled. Minimum password character rules and email delivery settings have not been independently verified.
- The remaining learning-page placeholders and recording/assessment persistence belong to later learning phases, not this authentication scope.

## Future account export
Use a protected server function that revalidates the requesting user, reads their records through the user-scoped client, includes only their profile/settings/learning records, and returns an expiring download. Never accept another user's ID as an authorization decision. Do not include tokens, credentials, signed avatar URLs or shared private infrastructure metadata.

## Future account deletion
Require an explicit destructive confirmation and recent reauthentication. Verify identity in the handler before loading a privileged client. Derive account ID from validated identity, never caller-supplied parameters. Delete only owner-folder storage and this user's records; handle failures idempotently, end the session, and clear local recovery data. No deletion handler or administrative endpoint is exposed in Phase 2C.
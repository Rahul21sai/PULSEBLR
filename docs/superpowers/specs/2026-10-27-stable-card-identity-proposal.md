# Stable card identity — approved decision

Status: approved by Rahul on 2026-10-28; implemented on `codex/hobnob-people`. Final verification
results live in `docs/verification/hobnob-parity/comparison.md`.

The signed-in Hobnob flow saves a registered card owner, while PulseBLR currently resolves captures
by LinkedIn, email, phone, then name. Two different cards publishing only the same name can therefore
resolve to one Person. A revocable QR token cannot fix this: rotating it must not create a new human.

Approved change: assign an opt-in published card a random, persistent public profile identifier,
separate from its revocable URL token and from all Google/internal user identifiers. Captures retain
that profile identifier as an additional source identity. Person resolution remains scoped by the
recipient's userId and recognises that same source across event presentations and token rotation.

- No new service or dependency; no change to who may read a card or another user's contacts.
- No Google sub, email or MongoDB user id becomes public.
- Profile identity alone cannot fetch a card; enabled state and the current URL token still guard reads.
- Existing LinkedIn/email/phone matches remain reusable; conflicting evidence produces a reviewable
  suggestion rather than automatically merging existing people.
- Without a recognised source profile or durable contact field, the current name-only limitation
  remains explicitly visible; no fabricated confidence score is introduced.
- Tests must cover two cards with the same name, one card across events and token rotations, a prior
  LinkedIn capture later saved as a card, collision/merge handling, offline replay and cross-user scope.

Privacy tradeoff: recipients can recognise that two separately shared card URLs belong to the same
profile after token rotation. Rotation continues to revoke reading access; it does not erase already
saved encounters or make a known person anonymous.

The identifier is `cp_` plus 22 random base64url characters. It is initialized with atomic compare
and set, stored separately from the revocable read token, and never accepted from an owner editor.
Contact source metadata is immutable after creation. Person source claims are unique within each
recipient, including merged tombstones. Strong aliases can suggest review but do not merge two
conflicting profiles automatically. Source-aware unmerge preserves original capture ownership.

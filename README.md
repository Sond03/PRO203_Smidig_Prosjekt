# PRO203_Smidig_Prosjekt

# Turnip: Ett-klikk-registrering

Prototype for rask registrering av avvik og erfaringer 

## Tech Stack

- Next.js (App Router) with TypeScript, frontend and backend in one app
- PostgreSQL

  ### Prerequisites

- Node.js 20 or newer
- PostgreSQL 15 or newer (local install or Docker)

  ### Branches

- `main` is always working and is what we demo. No direct pushes.
- Create feature branches named after the Scrumwise card:
  `feature/<short-description>`, `fix/<short-description>`, `docs/<short-description>`.
- Delete the branch after merging.

### Pull requests

- Every change to `main` goes through a pull request.
- At least one teammate (not the author) must review and approve.
- Keep PRs small: one Scrumwise card per PR.
- Link the Scrumwise card in the PR description.

### Commit messages

Short and descriptive, in English, in the imperative:
`Add calendar lookup for prefilled project field`

### Definition of Done

- Acceptance criteria on the card are met
- Code is reviewed and merged into `main`
- The feature works when run from a fresh clone
- No secrets or customer data are committed

## Security and Data

- Never commit `.env` files, passwords or real customer data.
- Use only the test data provided by Turnip.
- Tenant isolation: every query must be scoped to the current customer.

## Process Documentation

We use Scrum with Scrumwise for the product backlog, sprint backlog,
burndown chart and time tracking. Sprint planning, review and
retrospective notes are included in our sprint documentation.

## Context

Case provided by Turnip AS. Pilot customers: Rambøll and Solva.

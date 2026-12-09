# Architecture

Start here to find the diagram for the part you care about, then follow its **Files** list into the code. Every diagram
is Mermaid in Markdown, so GitHub renders it in place; each file opens with a short "how to read this".

| # | Diagram | Shows | Owned by |
|---|---|---|---|
| 1 | [System context](01-system-context.md) | the timeline, the globe, the wiki and GitHub/Cloudflare, and who talks to whom | [world-globe-embed](https://github.com/Flanz1/world-globe-embed/tree/main/docs/architecture) (mirrored here) |
| 2 | [Embed contract](02-embed-contract.md) | URL parameters, `wge-theme`, `wge-theme-request`, `ft-select`, the hand-kept copies | [world-globe-embed](https://github.com/Flanz1/world-globe-embed/tree/main/docs/architecture) (mirrored here) |
| 3 | [Runtimes and deploys](03-runtimes-and-deploys.md) | browser, GitHub Pages, the Cloudflare Worker, GitHub, and the three workflows | this repo |
| 4 | [Folder dependencies](04-folder-dependencies.md) | which folder may import which (there are no exceptions) | this repo |
| 5 | [Content data flow](05-content-data-flow.md) | schema → validate → build → fetch → save | this repo |
| 6 | [Sign-in](06-sign-in.md) | GitHub sign-in through the Worker, session token and renewal | this repo |
| 7 | [Save](07-save.md) | draft → save → commit → deploy, including the conflict case | this repo |
| 10 | [Page internals](10-page-internals.md) | document → resolved model → view, with edit mode on top | this repo |

The numbers are shared with world-globe-embed's `docs/architecture/`, so "diagram 2" means the same thing in both
repos; the gaps (8, 9) are globe-only diagrams.

**Diagrams 1 and 2** are shared with world-globe-embed. The copy there is the source; this repo keeps a verbatim mirror
with a header naming the source commit (diagram 1: `e99550a`, globe #337; diagram 2: `43f3b99`, globe #355), and any change lands as a pair of PRs, one in each repo. The
timeline's side of the seam, with line numbers, is also in
[review.md → The seam with world-globe-embed](review.md#the-seam-with-world-globe-embed).

**The review** behind these diagrams, with the ranked findings and the open questions, is [review.md](review.md).

## Keeping them true

- The diagrams draw the code as it is. A PR that moves a boundary (a folder, a route, a message, a state owner) updates
  the diagram that shows it in the same change.
- Diagram 4's rules are enforced by `tests/layers.test.ts`, which runs in CI; a PR that moves a boundary changes the test's `ALLOWED` table in the same change.

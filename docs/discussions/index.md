---
permalink: discussions/
layout: default
title: Release posts
description: One announcing post per released version, kept in the tree beside the changelog it summarizes, and ready to paste into a discussion thread.
---

# Release posts

One post per release, in the shape the family already uses (coreforge's [docs/discussions/index.md](https://github.com/dhaupin/coreforge/blob/main/docs/discussions/index.md)). The post is versioned source in this tree, next to the changelog it summarizes, and the file's raw markdown is the announcement: view source, copy, drop the frontmatter, post.

The reason to keep them here rather than only in a forum: a release post is a claim about what shipped, and this tree already refuses claims it cannot verify. `CHANGELOG.md` is gated, `version:check` refuses a tree where the version copies disagree, and the docs gates refuse a page whose links or frontmatter are wrong.

## The conventions

- **One file per release, named after it.** `announcing-vX.Y.Z.md`, matching the version on npm on the day the post is written. Never reuse a filename. If a release gets a retry, fold the delta into the same post.
- **Frontmatter.** The four fields every docs page carries (`permalink`, `layout`, `title`, `description`) plus `version`. The permalink is `discussions/announcing-vX.Y.Z/` with the trailing slash: a dotted, slashless slug makes Jekyll emit an extensionless file, and the post drops out of the sitemap.
- **Timing.** Write the post against the released version, not the dev tree. A post describing a version that is not on the registry yet carries `staged - not on npm yet` in the table below, and the cell becomes `<date> on npm` in the commit that first serves that version, never earlier.
- **Facts.** Every number and claim in a post is checked against the shipped artifact. The docs gates run on these files like every other page.

## The index

| post | version | live |
| --- | --- | --- |
| [Announcing pipestruct v1.1.1](/pipestruct/discussions/announcing-v1.1.1/) | 1.1.1 | staged - not on npm yet |
| [Announcing pipestruct v1.1.0](/pipestruct/discussions/announcing-v1.1.0/) | 1.1.0 | 2026-12-27 on npm |
| [Announcing pipestruct v1.0.0](/pipestruct/discussions/announcing-v1.0.0/) | 1.0.0 | 2026-12-21 on npm |
| [Announcing pipestruct v0.9.0](/pipestruct/discussions/announcing-v0.9.0/) | 0.9.0 | 2026-12-21 on npm |

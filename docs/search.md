---
title: "Search"
description: "Static full-text search over the pipestruct docs, powered by Pagefind indexing the final baked HTML."
author: "Creadev.org"
lang: "en"
date: 2026-10-23
last_modified_at: 2026-10-23
nav_order: 10
layout: default
version: 0.2.0
permalink: /search
---

# Search

<div id="search"></div>
<link href="{{ '/pagefind/pagefind-ui.css' | relative_url }}" rel="stylesheet">
<script src="{{ '/pagefind/pagefind-ui.js' | relative_url }}"></script>
<script>
  new PagefindUI({ element: '#search', showSubResults: true })
</script>

<div class="crosslinks">
<p><strong>More in these docs:</strong>
<a href="{{ '/' | relative_url }}">home</a> ·
<a href="https://github.com/dhaupin/pipestruct/blob/main/spec/SPEC.md">SPEC v1</a> ·
<a href="{{ '/reference/writing-a-pack' | relative_url }}">the pack gate</a></p>
</div>

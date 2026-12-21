---
title: "Run it"
description: "Four ways in, one contract. The engine on Node, the reference port in Python, the embedding port in PHP, and the WordPress wiring a plugin needs."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-21
nav_order: 11
permalink: guides
layout: default
version: 1.0.0
---
# Run it

One contract, four ways in. Every page here is the same three questions: what the frame decides, what your code is allowed to do about it, and where the receipt goes.

If you have not run pipestruct at all yet, do [Start here](/pipestruct/start) first. It installs the package, runs a shipped pack, and writes one of your own in about five minutes. The pages here assume that much.

| host | start with | the shape |
|---|---|---|
| Node | [Run it on Node](/pipestruct/guides/run-node) | the reference implementation, a pack per policy |
| Python | [Run it in Python](/pipestruct/guides/run-python) | the reference port, table packs and a worker child |
| PHP | [Run it in PHP](/pipestruct/guides/run-php) | one process per request, a ledger, three phases |
| WordPress | [Run it on WordPress](/pipestruct/guides/run-wordpress) | the same port wired into a WooCommerce site |

## Which one

The engine is the whole thing and the ports are the parts of it a host can hold. If you are writing a pack that decides what happens to an event, start with Node, because that is where the contract is defined and every port is checked against it.

If your code already lives inside a request that somebody else's host starts, start with the port for that host. A shared-hosting plugin never gets a daemon, so the PHP port does not pretend to be one: it embeds, it does not run.

If you are running a site with a cart on it, read the WordPress page before you set a number. The cart is where a throttle that looks correct breaks a normal shopper.

## The rule that holds across all four

A gate decides, an act dials, a witness observes. Nothing that observes may change what happened, and nothing that decides may dial, because a gate that has already acted has nothing left to refuse. That is `reference/stages` for the lifecycle and it is the same three phases in a single request.

Every decision leaves a receipt. If you cannot say what the frame decided about a request, the wiring is wrong, not the policy.

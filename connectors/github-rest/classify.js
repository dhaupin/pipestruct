import { githubRest } from '../../classifiers/github-rest.mjs';

// The GitHub connector's face on the classifier engine. The rules live in
// `classifiers/github-rest.mjs` as data, because the same engine serves any
// service whose writes can be classified, and the engine lives in
// `src/classify.mjs`. This file exists so a caller in this connector does not
// have to know either of those paths.
//
//   read        repeating it is free, and a conditional request costs no quota
//   squashable  many calls collapse into one call with the same result
//   coalescible last write wins on the key, so the intermediate ones can go
//   serial      every call is an artifact; dropping one loses something

/**
 * Classify one GitHub REST operation, and name the key its class acts on.
 *
 * @param {{method?: string, path?: string}} operation
 * @returns {{class: string, key: string|null, identity: string|null, retrySafe: boolean, why: string}}
 */
export function classifyOperation(operation = {}) {
  return githubRest.classify(operation);
}

/**
 * One line for an operator: what this operation is, what it merges on, and
 * whether repeating it is safe.
 *
 * @param {{method?: string, path?: string}} operation
 * @returns {string}
 */
export function explainOperation(operation = {}) {
  return githubRest.explain(operation);
}

/**
 * The forge's own backoff, in seconds, or null when the response is not a
 * throttle. `retry-after` wins, and `x-ratelimit-remaining: 0` plus the reset
 * epoch is the shape GitHub uses for a primary limit.
 *
 * @param {{status?: number, headers?: object}} response
 * @param {number} now Seconds since the epoch, injectable for tests.
 * @returns {number|null}
 */
export function retryAfterOf(response = {}, now = Math.floor(Date.now() / 1000)) {
  return githubRest.backoff(response, now);
}

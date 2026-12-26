import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import { SUBJECTS, createSubjectBudgets } from './budget.mjs';
import { STAGE_NAMES } from './stages.mjs';
import { assertOptions, readJsonFile, readTextFile, refuse, show } from './refusals.mjs';

// An agent definition is the smallest artifact that says what an agent is
// allowed to do: a name, a purpose, the tools it may hold, and - in this
// family - the gate it runs behind. It is Markdown with YAML front matter, the
// shape coreforge's `.agents/agents/*.md` already uses, so an agent written for
// one project is legible to the other.
//
// The front matter is a CLOSED schema: an unknown key is a refusal, not a
// comment. A field nobody reads is a promise nobody keeps, and the whole point
// of a boilerplate is that a copy of it is already correct.

const vocab = JSON.parse(
  readFileSync(new URL('../spec/agent-tools.json', import.meta.url), 'utf8'),
);

export const AGENT_TOOLS = Object.freeze([...vocab.tools]);
export const PERMISSION_MODES = Object.freeze([...vocab.permissionModes]);
export const WINDOWS = Object.freeze([...vocab.windows]);

export const AGENT_FIELDS = Object.freeze([
  'name', 'description', 'tools', 'model', 'permission_mode', 'color', 'gate',
]);

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DURATION = new RegExp(`^\\d+[${WINDOWS.join('')}]$`);
const GATE_FIELDS = Object.freeze(['provider', 'subject', 'stages', 'budget']);
const BUDGET_FIELDS = Object.freeze(['limit', 'window']);

// A scalar is a string unless it is an integer: `limit: 5000` is a number, and
// `window: 1h` stays text, so the schema never has to guess which is which.
const scalar = (value) => {
  const text = unquote(value);
  return /^-?\d+$/.test(text) ? Number(text) : text;
};

const unquote = (value) => {
  const text = String(value).trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
};

// A YAML subset: scalars, `>` folded blocks, `- ` lists, and one level of nested
// maps (two in practice, for `gate.budget`). Anything outside it is refused by
// name rather than half-read, because a parser that guesses is a parser that
// silently drops a field.
function parseYamlSubset(text) {
  const lines = text.split(/\r?\n/);
  let index = 0;
  const indentOf = (line) => line.match(/^ */)[0].length;

  const skipBlank = () => {
    while (index < lines.length && (lines[index].trim() === '' || lines[index].trim().startsWith('#'))) index += 1;
  };

  const parseList = (indent) => {
    const list = [];
    while (index < lines.length) {
      skipBlank();
      const raw = lines[index];
      if (raw === undefined || indentOf(raw) !== indent || !raw.trim().startsWith('- ')) break;
      list.push(scalar(raw.trim().slice(2)));
      index += 1;
    }
    return list;
  };

  const parseFolded = (indent) => {
    const parts = [];
    while (index < lines.length) {
      const raw = lines[index];
      if (raw.trim() === '') { index += 1; continue; }
      if (indentOf(raw) <= indent) break;
      parts.push(raw.trim());
      index += 1;
    }
    return parts.join(' ');
  };

  const parseBlock = (indent) => {
    // A null prototype keeps a front matter key named `__proto__` from
    // becoming the object's prototype, which would hide it from the closed
    // schema instead of being refused by it.
    const object = Object.create(null);
    while (index < lines.length) {
      skipBlank();
      const raw = lines[index];
      if (raw === undefined) break;
      const here = indentOf(raw);
      if (here < indent) break;
      if (here > indent) refuse('bad_manifest', `unexpected indentation at "${raw.trim()}"`);
      const line = raw.trim();
      if (line.startsWith('- ')) break;
      const match = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
      if (!match) refuse('bad_manifest', `front matter line "${line}" is not key: value`);
      const [, key, rest] = match;
      if (Object.prototype.hasOwnProperty.call(object, key)) refuse('bad_manifest', `front matter repeats ${key}`);
      index += 1;
      if (rest === '') {
        const next = lines[index];
        if (next === undefined) { object[key] = null; continue; }
        const nextIndent = indentOf(next);
        if (next.trim().startsWith('- ')) object[key] = parseList(nextIndent);
        else if (next.trim() !== '' && nextIndent > indent) object[key] = parseBlock(nextIndent);
        else object[key] = null;
      } else if (rest === '>' || rest === '>-' || rest === '>+') {
        object[key] = parseFolded(indent);
      } else {
        if (rest.startsWith('|') || rest.startsWith('{') || rest.startsWith('[')) {
          refuse('bad_manifest', `front matter uses "${rest[0]}", which this schema does not read`);
        }
        object[key] = scalar(rest);
      }
    }
    return object;
  };

  const parsed = parseBlock(0);
  skipBlank();
  if (index < lines.length) refuse('bad_manifest', `front matter left "${lines[index].trim()}" unread`);
  return parsed;
}

/**
 * Split an agent definition into its front matter and its prose.
 *
 * @param {string} text
 * @returns {{data: object, body: string}}
 */
export function parseFrontMatter(text) {
  if (typeof text !== 'string') refuse('bad_manifest', 'an agent definition is text');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) refuse('bad_manifest', 'an agent definition opens with a --- front matter block');
  return { data: parseYamlSubset(match[1]), body: match[2] };
}

const isString = (value) => typeof value === 'string' && value.trim().length > 0;

/**
 * Validate and normalise an agent definition. The returned object is what the
 * rest of the family reads, so a caller never re-derives a default.
 *
 * @param {object} data parsed front matter
 * @param {{body?: string}} [options]
 */
export function assertAgent(data, options = {}) {
  const { body = '' } = assertOptions(options, 'assertAgent');
  if (!data || typeof data !== 'object') refuse('bad_manifest', 'an agent definition needs front matter');
  // The schema is closed over the fields the caller wrote, not over whatever
  // its prototype happens to answer. A copy of the own fields makes an
  // inherited `name` or `gate` a missing field rather than a free pass, and a
  // getter that throws is a refusal rather than a TypeError from the reader.
  let own;
  try {
    own = { ...data };
  } catch (error) {
    refuse('bad_manifest', `an agent definition could not be read: ${show(error)}`);
  }
  for (const key of Object.keys(own)) {
    if (!AGENT_FIELDS.includes(key)) refuse('bad_manifest', `agent field "${key}" is not in the schema (${AGENT_FIELDS.join(', ')})`);
  }

  const { name, description, tools } = own;
  if (!isString(name) || !NAME.test(name)) {
    refuse('bad_manifest', `agent name must match ${NAME} (a slug, e.g. agent-alpha), got ${show(name)}`);
  }
  if (!isString(description)) refuse('bad_manifest', `${name} has no description`);
  const opened = (description.match(/<example>/g) ?? []).length;
  const closed = (description.match(/<\/example>/g) ?? []).length;
  if (opened !== closed) refuse('bad_manifest', `${name} has ${opened} <example> tag(s) and ${closed} </example>`);

  if (!Array.isArray(tools) || tools.length === 0) refuse('bad_manifest', `${name} names no tools`);
  const seen = new Set();
  for (const tool of tools) {
    if (!AGENT_TOOLS.includes(tool)) refuse('bad_manifest', `${name} names tool "${show(tool)}", which is not in spec/agent-tools.json`);
    if (seen.has(tool)) refuse('bad_manifest', `${name} names ${show(tool)} twice`);
    seen.add(tool);
  }

  const model = own.model ?? 'inherit';
  if (!isString(model)) refuse('bad_manifest', `${name} has model ${show(own.model)}`);
  const permissionMode = own.permission_mode ?? 'confirm_risky';
  if (!PERMISSION_MODES.includes(permissionMode)) {
    refuse('bad_manifest', `${name} has permission_mode "${show(permissionMode)}", not one of ${PERMISSION_MODES.join(', ')}`);
  }
  if (own.color !== undefined && !isString(own.color)) refuse('bad_manifest', `${name} has color ${show(own.color)}`);

  const gate = assertGate(own.gate, name);

  return Object.freeze({
    name,
    description,
    tools: Object.freeze([...tools]),
    model,
    permissionMode,
    color: own.color ?? null,
    gate,
    body,
  });
}

function assertGate(gate, name) {
  if (gate === undefined || gate === null) return null;
  if (typeof gate !== 'object' || Array.isArray(gate)) refuse('bad_manifest', `${name} has a gate that is not a map`);
  let own;
  try {
    own = { ...gate };
  } catch (error) {
    refuse('bad_manifest', `${name} gate could not be read: ${show(error)}`);
  }
  for (const key of Object.keys(own)) {
    if (!GATE_FIELDS.includes(key)) refuse('bad_manifest', `${name} gate field "${key}" is not in the schema (${GATE_FIELDS.join(', ')})`);
  }

  const { provider, subject, stages, budget } = own;
  if (!isString(provider)) refuse('bad_manifest', `${name} gate names no provider (e.g. github-rest, stripe-rest, openai-agents)`);
  if (!SUBJECTS.includes(subject)) {
    refuse('bad_manifest', `${name} gate counts per "${show(subject)}", not one of ${SUBJECTS.join(', ')}`);
  }
  if (!Array.isArray(stages) || stages.length === 0) refuse('bad_manifest', `${name} gate names no stages`);
  const seenStages = new Set();
  for (const stage of stages) {
    if (!STAGE_NAMES.includes(stage)) refuse('bad_manifest', `${name} gate names stage "${show(stage)}", not one of the nine (${STAGE_NAMES.join(', ')})`);
    if (seenStages.has(stage)) refuse('bad_manifest', `${name} gate names stage "${show(stage)}" twice`);
    seenStages.add(stage);
  }

  let limits = null;
  if (budget !== undefined && budget !== null) {
    if (typeof budget !== 'object' || Array.isArray(budget)) refuse('bad_manifest', `${name} gate budget is not a map`);
    let ownBudget;
    try {
      ownBudget = { ...budget };
    } catch (error) {
      refuse('bad_manifest', `${name} gate budget could not be read: ${show(error)}`);
    }
    for (const key of Object.keys(ownBudget)) {
      if (!BUDGET_FIELDS.includes(key)) refuse('bad_manifest', `${name} budget field "${key}" is not in the schema (${BUDGET_FIELDS.join(', ')})`);
    }
    if (!Number.isInteger(ownBudget.limit) || ownBudget.limit < 1) refuse('bad_manifest', `${name} budget limit must be a positive integer`);
    if (!isString(ownBudget.window) || !DURATION.test(ownBudget.window) || Number(ownBudget.window.slice(0, -1)) <= 0) {
      refuse('bad_manifest', `${name} budget window must be a positive duration like 30m or 1h, got ${show(ownBudget.window)}`);
    }
    limits = Object.freeze({ limit: ownBudget.limit, window: ownBudget.window });
  }

  return Object.freeze({
    provider,
    subject,
    stages: Object.freeze([...stages]),
    budget: limits,
  });
}

/**
 * Read and validate an agent definition from disk.
 *
 * @param {string} path
 */
export function agentFromFile(path) {
  const text = readTextFile(path, 'bad_usage', { noFollow: true });
  const { data, body } = parseFrontMatter(text);
  const agent = assertAgent(data, { body });
  // One identity, not two. A file whose name disagrees with its `name` is how a
  // repo ends up with an agent nobody can find by the name it is called.
  const file = basename(path).replace(/\.md$/, '');
  if (file !== agent.name) {
    refuse('bad_manifest', `${path} declares name "${agent.name}" and the file is "${file}" - one agent, one name`);
  }
  return agent;
}

/** A window as milliseconds: the gate's unit, so a schema never carries two. */
export function windowMs(window) {
  if (!isString(window) || !DURATION.test(window)) refuse('bad_manifest', `not a duration: ${show(window)}`);
  const amount = Number(window.slice(0, -1));
  if (amount <= 0) refuse('bad_manifest', `a budget window is positive, got ${show(window)}`);
  const unit = window.slice(-1);
  const scale = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
  return amount * scale;
}

/**
 * The budget table an agent's gate declares, ready to hand to `sendPlan`. An
 * agent with no gate has no budget, and that is a refusal to guess rather than a
 * default: a limit nobody wrote down is a limit nobody meant.
 *
 * @param {object} agent a definition from `assertAgent`/`agentFromFile`
 * @param {{maxSubjects?: number}} [options]
 */
export function budgetsFor(agent, options = {}) {
  const { maxSubjects = 64 } = assertOptions(options, 'budgetsFor');
  if (!Number.isInteger(maxSubjects) || maxSubjects < 1) {
    refuse('bad_usage', `budgetsFor maxSubjects must be a positive integer, got ${show(maxSubjects)}`);
  }
  let budget;
  try {
    budget = agent?.gate?.budget ?? null;
  } catch (error) {
    refuse('bad_manifest', `an agent gateway could not be read: ${show(error)}`);
  }
  if (budget === null) {
    const who = typeof agent?.name === 'string' ? agent.name : show(agent?.name ?? 'the agent');
    refuse('bad_manifest', `${who} declares no gate budget, so there is no table to spend from`);
  }
  let limitValue;
  let windowValue;
  try {
    limitValue = budget.limit;
    windowValue = budget.window;
  } catch (error) {
    refuse('bad_manifest', `an agent gate budget could not be read: ${show(error)}`);
  }
  return createSubjectBudgets({ limit: limitValue, windowMs: windowMs(windowValue), maxSubjects });
}

/**
 * A definition that lists its stages is a promise about where the agent acts.
 * The runtime holds it to that promise, so a stage outside the list is refused
 * by name rather than run and regretted.
 *
 * @param {object} agent
 * @param {string} stageName
 */
export function assertStageAllowed(agent, stageName) {
  let gate;
  let stages;
  try {
    gate = agent?.gate ?? null;
    if (gate !== null) stages = gate.stages ?? null;
  } catch (error) {
    refuse('bad_manifest', `an agent gate could not be read: ${show(error)}`);
  }
  if (gate === null) return true;
  if (typeof gate !== 'object' || Array.isArray(gate)) refuse('bad_manifest', 'an agent gate is a map');
  if (stages === null) return true;
  if (!Array.isArray(stages)) refuse('bad_manifest', 'an agent gate stages is a list or null');
  if (!stages.includes(stageName)) {
    const asked = typeof stageName === 'string' ? stageName : show(stageName);
    const declared = stages.map((stage) => (typeof stage === 'string' ? stage : show(stage))).join(', ');
    const who = typeof agent.name === 'string' ? agent.name : show(agent.name);
    refuse('stage_refused', `${who} does not declare ${asked} (it declares ${declared})`);
  }
  return true;
}

/**
 * The gate names a provider, and the provider is what classifies the write. An
 * agent bound to one classifier cannot quietly spend another's rules.
 *
 * @param {object} agent
 * @param {{id: string}} classifier
 */
export function assertProvider(agent, classifier) {
  const gate = agent?.gate ?? null;
  if (gate === null) return true;
  if (typeof gate !== 'object' || Array.isArray(gate)) refuse('bad_manifest', 'an agent gate is a map');
  const provider = gate.provider ?? null;
  if (provider === null) return true;
  if (!isString(provider)) refuse('bad_manifest', 'an agent gate provider must be a non-empty string or null');
  if (!classifier || classifier.id !== provider) {
    const who = typeof agent?.name === 'string' ? agent.name : show(agent?.name);
    const found = typeof classifier?.id === 'string' ? classifier.id : show(classifier?.id ?? 'none');
    refuse('bad_manifest', `${who} is bound to ${provider}, and this classifier is ${found}`);
  }
  return true;
}

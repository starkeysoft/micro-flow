# LoopStep

Iterates over a collection or repeats logic according to one of four loop types: `for`, `for_each`, `while`, and `generator`. Each iteration executes the configured `callable` and the results are collected into an array.

**Extends:** [LogicStep](logic_step.md)

## Table of Contents
- [Constructor](#constructor)
- [Properties](#properties)
- [Loop Types](#loop-types)
- [Methods](#methods)
- [Events](#events)
- [Examples](#examples)
- [Related](#related)

## Constructor

### `new LoopStep(options)`

Creates a new LoopStep instance.

#### Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `options.name` | `string` | `'step-<uuid>'` | Human-readable identifier. |
| `options.loop_type` | `string` | `loop_types.FOR_EACH` | One of `'for'`, `'for_each'`, `'while'`, `'generator'`. See [`loop_types`](../../../enums/loop_types.md). |
| `options.iterable` | `Array\|Iterable\|Function` | — | Collection to iterate. Required for `for_each` and `generator` loops. Can be a function that returns the iterable (evaluated at execution time, on every run; the function itself stays in `iterable`). |
| `options.callable` | `Function\|Step\|Workflow` | `Step.noop` | Body executed each iteration. Access `this.current_item` for the current element. A `Step`/`Workflow` inherits this loop step's `parent_workflow_id` and state (see below) before the loop runs. |
| `options.loop_callable_registry_key` | `string\|null` | `null` | Registry key to serialize the per-iteration `callable` under when it's a function, instead of the function's name. Resolved from the `CallableRegistry` passed to `hydrate()`, and restored onto the hydrated step. See [Persistence](step.md#persistence). |
| `options.conditional` | `Object` | — | `{ subject, operator, value }` — used by `while` loops to decide whether to continue. |
| `options.iterations` | `number` | `0` | Number of iterations for `for` loops. Clamped to `max_iterations`. |
| `options.max_iterations` | `number` | `1000` | Safety cap on the number of iterations to prevent infinite loops. |
| `options.max_retries` | `number` | `0` | Maximum number of additional attempts after a failure. See [Step](step.md#constructor). |
| `options.max_timeout_ms` | `number\|null` | `30000` | Milliseconds before an attempt times out and is treated as a failure. The timeout covers the **whole loop** (all iterations together), not each iteration. Each retry gets the full budget. Set it to `null` (or `Infinity`) for loops that may run longer than 30 seconds. |

## Properties

| Property | Type | Description |
|----------|------|-------------|
| `iterable` | `any` | The iterable (or function returning one) used by `for_each` and `generator` loops. |
| `loop_type` | `string` | The configured loop type. |
| `loop_callable_registry_key` | `string\|null` | Registry key the per-iteration `callable` is serialized under when it's a function, instead of the function's name. |
| `iterations` | `number` | Iteration count for `for` loops, or number of iterations completed. |
| `max_iterations` | `number` | Maximum allowed iterations. |
| `results` | `Array` | Accumulated results from each iteration's callable. Reset to `[]` at the start of each run, so a loop that runs again doesn't append to the previous run's results. |
| `current_item` | `any` | The item currently being processed in `for_each` (set before each iteration). |

All properties from [LogicStep](logic_step.md) are inherited.

## Loop Types

### `for` — Fixed iteration count

Runs `callable` exactly `iterations` times (capped at `max_iterations`). Useful when you need to repeat an action a known number of times.

### `for_each` — Iterate over a collection

Iterates over `iterable`. Before each invocation of `callable`, `this.current_item` is set to the current element. Throws if no iterable is provided.

### `while` — Condition-based loop

Loops as long as `checkCondition()` returns `true` and `iterations < max_iterations`. Requires a valid `conditional` configuration.

### `generator` — Generator/async generator

`callable` must be a generator or async generator function. Each `yield` value is collected. Respects `max_iterations`.

## Methods

### `propagateStateToLoopCallable()`

Internal. When `callable` is a `Step`/`Workflow` (not a plain function), stamps it with this loop step's own `parent_workflow_id`, `use_state_singleton`, and `state` - called automatically at the start of every `*_loop()` method below. Without this, a `Step`/`Workflow` callable would never be added to the workflow via `addStep()`, and so would read/write its own disconnected state instead of the workflow's.

---

### `async runIteration()` → `Promise<*>`

Internal. Runs the per-iteration callable once and returns its result, then calls [`Step.throwIfFailed()`](step.md#static-throwiffailedobj) on it. If the callable is a `Step`/`Workflow` that ended up failed, the error is thrown, which stops the loop and fails this `LoopStep` (retrying it first if `max_retries` is set) instead of the loop carrying on and finishing `complete`. Used by the `for`, `for_each`, and `while` loops.

Because a `Workflow` starts a new session each time it's executed, a `Workflow` works as a loop body: each iteration gets fresh `results`, and earlier iterations' runs are kept in its `sessions`. A nested workflow with `exit_on_error: false` finishes `complete` even if one of its steps fails, so it doesn't fail the loop.

---

### `async for_loop()` → `Promise<{message: string, result: any[]}>`

Executes the `for` loop logic.

**Returns:** `{ message: 'For loop complete', result: results[] }`

---

### `async for_each_loop()` → `Promise<{message: string, result: any[]}>`

Executes the `for_each` loop logic. If `iterable` is a function, it's called and its result is iterated, but `this.iterable` is left holding the function (so it's called again on a later run and can still be serialized).

**Returns:** `{ message: 'For each loop complete', result: results[] }`

**Throws:** `Error` if `iterable` is not set or is not iterable.

---

### `async while_loop()` → `Promise<{message: string, result: any[]}>`

Executes the `while` loop logic.

**Returns:** `{ message: 'While loop complete', result: results[] }`

**Throws:** `Error` if the conditional configuration is invalid.

---

### `async generator_loop()` → `Promise<{message: string, result: any[]}>`

Executes the generator loop. The callable is called as a generator, and each yielded value is collected.

**Returns:** `{ message: 'Generator loop complete', result: yielded[] }`

---

### `prepareForSerialization()` → `Object`

Extends [`LogicStep.prepareForSerialization()`](logic_step.md#prepareforserialization--object). The base `callable` field is overridden to hold the **per-iteration callable** you actually configured — at runtime, `this.callable` is reassigned internally to the loop-runner method (`for_loop`/`for_each_loop`/`while_loop`/`generator_loop`), so serializing it as-is would lose your real callable. `iterable` is persisted as-is when it's a plain array. A function-valued `iterable` is stored as `null`, with a registry reference in `iterable_callable` (via [`Step.serializeFunctionRef()`](step.md#static-serializefunctionreffn-registry_key--objectnull), keyed by the function's name), so register it in the `CallableRegistry` under that name. Other non-array iterables (e.g. a `Set`) are not persisted.

**Returns:** The `LogicStep` fields (with `callable` replaced) plus `loop_type`, `iterations`, `max_iterations`, `iterable` (or `null` if it's a function or non-array), `iterable_callable`, and `results`.

```
{
  ...,                          // Step/LogicStep fields — see Step § prepareForSerialization()
  conditional: { subject, operator, value },
  callable: { type: 'function', value: string } | { type: 'step' | 'workflow', value: {...} },
  loop_type: 'for' | 'for_each' | 'while' | 'generator',
  iterations: number,
  max_iterations: number,
  iterable: any[] | null,
  iterable_callable: { type: 'function', value: string } | null,
  results: [...]                // one entry per completed iteration
}
```

---

### `static hydrate(parsed_step, callableRegistry?)` → `LoopStep`

Resolves the per-iteration `callable` via [`Step.hydrateCallableField()`](step.md#static-hydratecallablefieldserialized-callableregistry--functionstepworkflowundefined) and a function-valued `iterable` from `iterable_callable` via [`Step.hydrateFunctionRef()`](step.md#static-hydratefunctionrefdescriptor-callableregistry--functionnull) (which warns and leaves `iterable` `null` if the name isn't registered, rather than throwing), delegates to `super.hydrate()`, then restores `results`.

**Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `parsed_step` | `Object` | A parsed step object (e.g., from `JSON.parse()`). |
| `callableRegistry` | `CallableRegistry\|null` | Registry used to resolve a function per-iteration callable. |

**Returns:** A hydrated `LoopStep` instance.

## Events

Emitted on `Workflow.events.step`:

| Event | When |
|-------|------|
| `LOOP_ITERATION_COMPLETE` | After each individual iteration completes. |

## Examples

### For loop — repeat N times

```javascript
import { Workflow, LoopStep, loop_types } from '@ronaldroe/micro-flow';

const wf = new Workflow({
  name: 'ping-service',
  steps: [
    new LoopStep({
      name: 'ping-3-times',
      loop_type: loop_types.FOR,
      iterations: 3,
      callable: async function () {
        const count = this.getState('counters.pings') + 1;
        this.setState('counters.pings', count);
        console.log(`Ping #${count}`);
        return { ping: count };
      },
    }),
  ],
});

wf.setState('counters.pings', 0);

const result = await wf.execute();
console.log(wf.getState('counters.pings')); // 3
```

### For each — process a collection

```javascript
import { Workflow, LoopStep, loop_types } from '@ronaldroe/micro-flow';

const users = [
  { id: 1, email: 'alice@example.com' },
  { id: 2, email: 'bob@example.com' },
  { id: 3, email: 'carol@example.com' },
];

const wf = new Workflow({
  name: 'email-blast',
  steps: [
    new LoopStep({
      name: 'send-emails',
      loop_type: loop_types.FOR_EACH,
      iterable: users,
      callable: async function () {
        const user = this.current_item;
        console.log(`Sending email to ${user.email}`);
        return { sent: true, userId: user.id };
      },
    }),
  ],
});

const result = await wf.execute();
// results[0].data.result → [{ sent: true, userId: 1 }, ...]
```

### For each — dynamic iterable from state

```javascript
import { Workflow, Step, LoopStep, loop_types } from '@ronaldroe/micro-flow';

const wf = new Workflow({
  name: 'process-queue',
  steps: [
    new Step({
      name: 'load-queue',
      callable: async function () {
        const tasks = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        this.setState('queue.tasks', tasks);
        return tasks;
      },
    }),
    new LoopStep({
      name: 'execute-tasks',
      loop_type: loop_types.FOR_EACH,
      iterable: () => wf.getState('queue.tasks'),
      callable: async function () {
        const task = this.current_item;
        return { taskId: task.id, done: true };
      },
    }),
  ],
});

await wf.execute();
```

### While loop — poll until ready

```javascript
import { Workflow, LoopStep, loop_types } from '@ronaldroe/micro-flow';

const wf = new Workflow({
  name: 'job-poller',
  steps: [
    new LoopStep({
      name: 'poll-job',
      loop_type: loop_types.WHILE,
      max_iterations: 20,
      conditional: {
        subject: () => wf.getState('job.status'),
        operator: '!==',
        value: 'complete',
      },
      callable: async function () {
        await new Promise(r => setTimeout(r, 100));
        return { status: this.getState('job.status') };
      },
    }),
  ],
});

wf.setState('job.status', 'pending');

// Simulates a job completing after 3 polls
let pollCount = 0;
const poller = setInterval(() => {
  pollCount++;
  if (pollCount >= 3) {
    wf.setState('job.status', 'complete');
    clearInterval(poller);
  }
}, 100);

await wf.execute();
console.log('Job status:', wf.getState('job.status')); // 'complete'
```

### Generator loop — produce values lazily

```javascript
import { Workflow, LoopStep, loop_types } from '@ronaldroe/micro-flow';

async function* fibonacci() {
  let [a, b] = [0, 1];
  while (true) {
    yield a;
    [a, b] = [b, a + b];
  }
}

const wf = new Workflow({
  name: 'fibonacci-sequence',
  steps: [
    new LoopStep({
      name: 'generate-fibs',
      loop_type: loop_types.GENERATOR,
      max_iterations: 10,
      callable: fibonacci,
    }),
  ],
});

const result = await wf.execute();
console.log(result.results[0].data.result);
// [0, 1, 1, 2, 3, 5, 8, 13, 21, 34]
```

### Listening to iteration events

```javascript
import { Workflow, LoopStep, loop_types } from '@ronaldroe/micro-flow';

const stepEvents = Workflow.events.step;
stepEvents.on('loop_iteration_complete', (data) => {
  console.log(`Iteration complete in "${data.name}"`);
});

const loop = new LoopStep({
  name: 'counted-loop',
  loop_type: loop_types.FOR,
  iterations: 3,
  callable: async () => ({ done: true }),
});

await loop.execute();
// logs 3 'Iteration complete' messages
```

## Related

- [LogicStep](logic_step.md) — Parent class providing `checkCondition()` for `while` loops.
- [Step § Persistence](step.md#persistence) — General serialization/hydration model.
- [CallableRegistry](../callable_registry.md) — Resolves a function per-iteration callable by name.
- [loop_types](../../../enums/loop_types.md) — `FOR`, `FOR_EACH`, `WHILE`, `GENERATOR` enum.
- [conditional_step_comparators](../../../enums/conditional_step_comparators.md) — Operators for `while` conditions.
- [step_event_names](../../../enums/step_event_names.md) — `LOOP_ITERATION_COMPLETE` and others.

# Micro-Flow

Micro-Flow is a small JavaScript library for running multi-step async logic as an object you can watch, pause, save and resume. Each step is named, timed, retried and reported on. The same code runs in Node.js 24+ and in modern browsers.

- [Live demos](https://micro-flow.softshell-sailfin.ts.net), with source in the [micro-flow-demo](https://github.com/starkeysoft/micro-flow-demo) repo
- [Micro-Flow Editor](https://www.npmjs.com/package/@ronaldroe/micro-flow-editor) ([source](https://github.com/starkeysoft/micro-flow-editor)), a drag-and-drop builder for logic flows that compiles to Micro-Flow
- [User survey](https://survey.alchemer.com/s3/8882776/Micro-Flow-User-Survey), which takes less than five minutes

## The problem

Most multi-step processes start life as one async function:

```javascript
async function checkout(cart) {
  validate(cart);
  await inventory.reserve(cart.items);
  const charge = await payments.charge(total(cart));
  await mailer.sendReceipt(charge.id);
}
```

That's fine until something goes wrong, or until someone asks a question the function can't answer:

- The payment gateway returns a 503 now and then. You add a retry loop around that one call, then a timeout with `Promise.race`, and the function is now mostly plumbing.
- A user reports a stuck checkout. Which step was it on? How long did each step take? You add logging at every `await` to find out.
- The UI should show "Reserving inventory..." while that step runs. Now the function needs a callback, or a store, threaded through it.
- A refund over $500 needs a manager's approval. The function has to stop, wait hours or days, and continue from where it stopped, possibly on a different server after a deploy. An `async` function can't be suspended to disk.
- The branching grows. Free shipping over $50, a different carrier per region, a skip for digital goods. The `if` statements end up nested between the API calls, and the shape of the process is hard to see.
- Tests have to mock every call in the chain to check one step.

Teams end up writing their own retry helpers, step logging, progress hooks and checkpoint code, usually more than once. Micro-Flow provides those pieces so the function can go back to describing the process.

## The same process with Micro-Flow

```javascript
import { Workflow, Step } from '@ronaldroe/micro-flow';

const checkout = new Workflow({
  name: 'checkout',
  exit_on_error: true,
  steps: [
    new Step({
      name: 'validate-cart',
      callable: async function () {
        const cart = this.getState('cart');
        if (!cart.items.length) throw new Error('Cart is empty');
        this.setState('total', cart.items.reduce((sum, item) => sum + item.price, 0));
      },
    }),
    new Step({
      name: 'reserve-inventory',
      callable: async function () {
        return inventory.reserve(this.getState('cart.items'));
      },
    }),
    new Step({
      name: 'charge-card',
      max_retries: 3,         // the gateway is flaky; try up to 3 more times
      max_timeout_ms: 10000,  // and give each attempt 10 seconds
      callable: async function () {
        const charge = await payments.charge(this.getState('total'));
        this.setState('charge_id', charge.id);
        return charge;
      },
    }),
    new Step({
      name: 'send-receipt',
      callable: async function () {
        return mailer.sendReceipt(this.getState('charge_id'));
      },
    }),
  ],
});

checkout.setState('cart', { items: [{ sku: 'mug', price: 12 }] });
await checkout.execute();

console.log(checkout.status);   // 'complete' or 'failed'
console.log(checkout.results);  // one { message, data } entry per step
```

Steps share data through the workflow's state (`this.getState()` and `this.setState()`), so nothing gets passed from call to call. Every step records its own status, timing, retries and errors. By default a failed step is reported and the workflow moves on to the next one; `exit_on_error: true` stops it at the first failure instead.

The callable inside each step is still an ordinary async function, so you can unit test it on its own.

## Features

- Retries and timeouts on any step, set with `max_retries` and `max_timeout_ms`. Each retry gets the full timeout again.
- Lifecycle events for every step and workflow (`STEP_RUNNING`, `STEP_RETRYING`, `STEP_FAILED`, `WORKFLOW_COMPLETE` and more than twenty others). Logging, metrics and progress bars can listen for them, so that code stays out of your steps.
- Pause and resume. `pause()` stops the workflow after the current step, and `resume()` picks up at the next one.
- Persistence. `serialize()` turns a workflow, including a paused one partway through, into a JSON string. `Workflow.hydrateSerialized()` rebuilds it later, in the same process or another one. Errors come back as real `Error` objects.
- Branching and looping as steps: `ConditionalStep` for if/else, `SwitchStep` with `Case`s, `LoopStep` for `for`, `for_each`, `while` and generator loops, and `FlowControlStep` to break or skip. The shape of the process stays visible in the workflow definition.
- `DelayStep` waits a number of milliseconds or until a specific time.
- Composition. A step's callable can be a function, another step, or a whole workflow, and when a nested workflow fails, so does the step that wraps it.
- Per-workflow state with dot paths (`this.setState('order.total', 42)`), shared by every step in that workflow and not by anything else.
- Cross-tab and cross-worker events. Every event is also sent over a `BroadcastChannel`, so another tab or worker can follow a workflow without extra setup.
- No framework ties. It works the same from React, Vue, Svelte, a game loop, a CLI or a server.
- Two runtime dependencies (`date-fns` and `node-schedule`, both used by `DelayStep`).

## Installation

```bash
npm install @ronaldroe/micro-flow
```

Micro-Flow needs Node.js 24 or newer. It's published as ES modules only.

## Examples

### Watching a workflow run

Events fire for every status change, and listeners receive a plain-data snapshot of the step or workflow. These listeners log retries and failures for every workflow in the process without touching the checkout code above:

```javascript
import { Workflow, step_event_names, workflow_event_names } from '@ronaldroe/micro-flow';

const { events } = Workflow;

events.step.on(step_event_names.STEP_RETRYING, (step) => {
  console.warn(`${step.name}: retry ${step.retry_count} of ${step.max_retries}`);
});

events.step.on(step_event_names.STEP_FAILED, (step) => {
  console.error(`${step.name} failed: ${step.errors.at(-1).message}`);
});

events.workflow.on(workflow_event_names.WORKFLOW_COMPLETE, (workflow) => {
  console.log(`${workflow.name} finished in ${workflow.timing.execution_time_ms}ms`);
});
```

Micro-Flow also logs status changes to the console. Turn that off with `State.set('log_suppress', true)`; events still fire.

### Branching

Conditions take a `subject`, an `operator` and a `value`. A function subject is called each time the condition is checked, which is how a condition reads data set by an earlier step. The operators include the usual comparisons plus `in`, `string_starts_with`, `regex_match`, `empty`, `is_type`, `custom_function` and others; the full list is in `conditional_step_comparators`.

```javascript
import { Workflow, ConditionalStep, SwitchStep, Case } from '@ronaldroe/micro-flow';

const shipping = new Workflow({
  name: 'shipping',
  steps: [
    new ConditionalStep({
      name: 'free-shipping',
      conditional: { subject: () => shipping.getState('total'), operator: '>=', value: 50 },
      true_callable: async function () { this.setState('shipping', 0); },
      false_callable: async function () { this.setState('shipping', 7.5); },
    }),
    new SwitchStep({
      name: 'pick-carrier',
      subject: () => shipping.getState('region'),
      cases: [
        new Case({
          name: 'domestic',
          conditional: { operator: '===', value: 'US' },
          callable: async function () { this.setState('carrier', 'usps'); },
        }),
        new Case({
          name: 'eu',
          conditional: { operator: 'in', value: ['DE', 'FR', 'NL'] },
          callable: async function () { this.setState('carrier', 'dhl'); },
        }),
      ],
      default_callable: async function () { this.setState('carrier', 'fedex-intl'); },
    }),
  ],
});
```

A branch can be a function, a `Step` or a whole `Workflow`.

### Loops and early exits

`LoopStep` runs its callable once per item, and the current item is `this.current_item`. A `FlowControlStep` set to `break` ends the workflow early when its condition is true.

```javascript
import { Workflow, Step, LoopStep, FlowControlStep, flow_control_types, loop_types } from '@ronaldroe/micro-flow';

const importer = new Workflow({
  name: 'import-signups',
  steps: [
    new Step({
      name: 'load',
      callable: async function () {
        this.setState('rows', await fetchSignups());
        this.setState('rejected', []);
      },
    }),
    new FlowControlStep({
      name: 'stop-if-nothing-to-import',
      flow_control_type: flow_control_types.BREAK,
      conditional: { subject: () => importer.getState('rows'), operator: 'empty' },
    }),
    new LoopStep({
      name: 'import-each-row',
      loop_type: loop_types.FOR_EACH,
      iterable: () => importer.getState('rows'),
      callable: async function () {
        const row = this.current_item;
        if (!row.email.includes('@')) {
          this.getState('rejected').push(row);
          return;
        }
        await crm.upsert(row);
      },
    }),
  ],
});
```

`max_iterations` (1000 by default) stops a `while` or generator loop that would otherwise run forever.

### Pausing for approval, then resuming somewhere else

This is the refund case from the top of the page. The first step asks for approval and pauses the workflow. The paused workflow is serialized and stored. When the manager approves, possibly days later in a different process, it's rebuilt and resumed from the next step.

Plain functions can't be turned into JSON, so a `CallableRegistry` maps names to functions. Register the same names wherever the workflow is rebuilt.

```javascript
import { Workflow, Step, CallableRegistry } from '@ronaldroe/micro-flow';

const registry = new CallableRegistry();

registry.register('requestApproval', async function requestApproval() {
  await notifyManager(this.getState('refund'));
  this.getState('workflow').pause();  // stop after this step
});

registry.register('issueRefund', async function issueRefund() {
  return payments.refund(this.getState('refund'));
});

const refund = new Workflow({
  name: 'large-refund',
  callable_registry: registry,
  steps: [
    new Step({ name: 'request-approval', callable: registry.get('requestApproval') }),
    new Step({ name: 'issue-refund', callable: registry.get('issueRefund') }),
  ],
});

refund.setState('refund', { order: 'A-1001', amount: 640 });
await refund.execute();          // refund.status === 'paused'
await db.save('refund:A-1001', refund.serialize());

// Later, when the manager approves:
const restored = Workflow.hydrateSerialized(await db.load('refund:A-1001'), registry);
restored.setState('refund', { order: 'A-1001', amount: 640 });
await restored.resume();         // runs issue-refund
```

Workflow state isn't serialized. Save what you need next to the serialized workflow and set it again after hydrating, as the last two lines do. `Step` and `Workflow` callables need no registry, because they serialize as part of the tree.

For per-step checkpoints, pass `result_per_step: true` and a `result_per_step_function`. It's called with the serialized workflow after every step, and the [launch-control demo](https://micro-flow.softshell-sailfin.ts.net) uses it to survive a page reload mid-launch.

### Following a workflow from another tab

Every event is also posted to a `BroadcastChannel` named after the event. `on()` only hears events from its own tab or worker; `onBroadcast()` hears the copies from everywhere else.

```javascript
import { Workflow, workflow_event_names, step_event_names } from '@ronaldroe/micro-flow';

// In a second tab, or a worker, that runs no workflow of its own:
Workflow.events.step.onBroadcast(step_event_names.STEP_RUNNING, (step) => {
  showCurrentStep(step.name);
});

Workflow.events.workflow.onBroadcast(workflow_event_names.WORKFLOW_COMPLETE, (workflow) => {
  showDone(workflow.name);
});
```

`onAny()` listens to both. The demo's launch-observer page mirrors a launch running in another tab this way.

### React

Here the steps know nothing about React. The component listens for `STEP_RUNNING` and turns each step's name into a progress label.

```jsx
import { useState } from 'react';
import { Workflow, Step, step_event_names } from '@ronaldroe/micro-flow';

const labels = {
  'validate': 'Checking your details...',
  'create-account': 'Creating your account...',
  'send-welcome': 'Sending your welcome email...',
};

function buildSignup(form) {
  return new Workflow({
    name: 'signup',
    exit_on_error: true,
    steps: [
      new Step({ name: 'validate', callable: async () => validate(form) }),
      new Step({ name: 'create-account', max_retries: 2, callable: async () => api.createAccount(form) }),
      new Step({ name: 'send-welcome', callable: async () => api.sendWelcome(form.email) }),
    ],
  });
}

export function SignupButton({ form }) {
  const [label, setLabel] = useState('Sign up');
  const [running, setRunning] = useState(false);

  async function submit() {
    setRunning(true);
    const signup = buildSignup(form);
    const onRunning = (step) => {
      if (step.parent_workflow_id === signup.id) setLabel(labels[step.name]);
    };

    Workflow.events.step.on(step_event_names.STEP_RUNNING, onRunning);
    await signup.execute();
    Workflow.events.step.off(step_event_names.STEP_RUNNING, onRunning);

    setLabel(signup.status === 'complete' ? 'Welcome aboard!' : 'Something went wrong. Try again?');
    setRunning(false);
  }

  return (
    <button onClick={submit} disabled={running}>
      {label}
    </button>
  );
}
```

### Vue

```vue
<template>
  <button @click="run" :disabled="running">
    {{ running ? 'Processing...' : 'Run' }}
  </button>
</template>

<script setup>
import { ref } from 'vue';
import { Workflow, Step } from '@ronaldroe/micro-flow';

const running = ref(false);

const report = new Workflow({
  name: 'build-report',
  steps: [
    new Step({ name: 'fetch', callable: async function () { this.setState('rows', await fetchRows()); } }),
    new Step({ name: 'render', callable: async function () { renderReport(this.getState('rows')); } }),
  ],
});

async function run() {
  running.value = true;
  await report.execute();  // a workflow can be executed any number of times
  running.value = false;
}
</script>
```

### Using it in the browser

Micro-Flow is published as unbundled ES modules for Node. It imports Node's `crypto` module (only for `crypto.randomUUID()`), and `node-schedule`, used by `DelayStep`, requires Node's `events` module. To load it in a browser, bundle it and point those two at browser versions: alias `crypto` to a small file that exports `randomUUID` from the Web Crypto API, and install the `events` package from npm. The demo repo's [`lib/bundle-micro-flow.js`](https://github.com/starkeysoft/micro-flow-demo/blob/main/lib/bundle-micro-flow.js) does this with esbuild, and [`lib/crypto-shim.js`](https://github.com/starkeysoft/micro-flow-demo/blob/main/lib/crypto-shim.js) is the shim.

## Core concepts

A `Workflow` runs its steps in order. It keeps a `results` entry for each step, a `sessions` record of every past run, and its own state. You can add, remove and reorder steps at any time, even while it's paused.

A `Step` wraps one unit of work, its callable, with retries, a timeout (30 seconds unless you change it; `null` turns it off), timing and status. The step classes are:

| Class | What it does |
|-------|--------------|
| `Step` | Runs a callable |
| `ConditionalStep` | Runs `true_callable` or `false_callable` depending on a condition |
| `SwitchStep` / `Case` | Runs the first matching case, or `default_callable` |
| `LoopStep` | Repeats a callable as a `for`, `for_each`, `while` or generator loop |
| `FlowControlStep` | Breaks out of, or skips the next step of, the workflow it's in |
| `DelayStep` | Waits a number of milliseconds or until a timestamp |

A callable is an async function, a `Step`, or a `Workflow`. Write function callables as `async function () {}` rather than arrow functions when they need `this.getState()`, `this.setState()` or `this.current_item`, because Micro-Flow binds them to the step. Inside any step, `this.getState('workflow')` is the workflow that owns it.

State is per workflow. Each `Workflow` has its own store, shared with every step it owns, including steps nested in branches and loops. Read and write it with dot paths through `getState()`, `setState()` and `deleteState()`. The process-wide `State` singleton from earlier versions still works but is deprecated; see [the State docs](docs/classes/state.md#deprecation-continuing-to-use-state) if you depend on it.

Events are grouped by type in `Workflow.events.workflow`, `Workflow.events.step` and `Workflow.events.state`. Each has `on`, `once`, `off`, `emit`, `onBroadcast` and `onAny`. The event names are exported as `workflow_event_names`, `step_event_names` and `state_event_names`.

## Use cases

On a server:

- ETL and data pipelines, where each stage is a step and a bad batch can be retried on its own
- Calls across several APIs or services that need retries, timeouts and a record of what happened
- Scheduled jobs and batch processing, with `DelayStep` for waits
- Long-running processes that wait for a person, such as approvals and reviews, and are stored in between

In the browser:

- Multi-step forms, sign-up flows and checkout wizards, with progress shown from events
- Chains of dependent API calls
- Sequenced animations, with `DelayStep` for the pauses between them
- Keeping several tabs in step, such as auth state or a shopping cart, through broadcast events
- Game logic, such as an NPC switching between idle and attack behavior with a `SwitchStep`

The [demos](https://micro-flow.softshell-sailfin.ts.net) cover most of these, including a rocket launch that uses nearly every feature, a robot you program from blocks, a kitchen where every order is its own workflow, and an n8n-style canvas that compiles to Micro-Flow.

## Documentation

- [API reference](docs/index.md)
- [Workflow](docs/classes/workflow.md)
- [Step](docs/classes/steps/step.md) and the [other step classes](docs/classes/steps/)
- [Events](docs/classes/events/event.md)
- [CallableRegistry and persistence](docs/classes/callable_registry.md)
- [State](docs/classes/state.md) (deprecated singleton)
- [Worked examples](docs/examples/) for Node, React, Vue and the browser

## License

MIT

# Micro-Flow Documentation

Master micro-flow, the lightweight logic orchestration engine for Node.js and modern browser environments.

## Table of Contents

### Getting Started
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Examples](examples/)

### Core Classes

#### Orchestration
- [Workflow](classes/workflow.md) - Manage and execute complex logic sequences with precision.
- [State](classes/state.md) - Coordinate cross-context events; its global state store is deprecated in favor of per-workflow state (see the [deprecation note](classes/state.md#deprecation-continuing-to-use-state)).
- [CallableRegistry](classes/callable_registry.md) - Resolve function callables by name so workflows and steps survive serialization.

#### Specialized Steps
- [Step](classes/steps/step.md) - Orchestrate individual units of work with built-in resilience.
- [LogicStep](classes/steps/logic_step.md) - Evaluate conditional logic during execution.
- [ConditionalStep](classes/steps/conditional_step.md) - Branch your logic flow based on state evaluation.
- [FlowControlStep](classes/steps/flow_control_step.md) - Control execution dynamically (break, skip).
- [CaseStep](classes/steps/case.md) - Implement match-style logic branches.
- [SwitchStep](classes/steps/switch_step.md) - Orchestrate switch-style logic paths.
- [LoopStep](classes/steps/loop_step.md) - Iterate over collections or repeat tasks.
- [DelayStep](classes/steps/delay_step.md) - Introduce precise delays into your pipeline.

#### Monitoring & Communication
- [Event](classes/events/event.md) - Broadcast and listen for lifecycle events.
- [WorkflowEvent](classes/events/workflow_event.md) - Monitor workflow-specific triggers.
- [StepEvent](classes/events/step_event.md) - Track individual step progress.
- [StateEvent](classes/events/state_event.md) - React to state mutations instantly.

### Enumerations

#### Type Enums
- [Base Types](enums/base_types.md) - Base component types (step/workflow)
- [Step Types](enums/step_types.md) - General step categorization
- [Sub Step Types](enums/sub_step_types.md) - Step class name mappings
- [Logic Step Types](enums/logic_step_types.md) - Logic step subcategories
- [Conditional Step Comparators](enums/conditional_step_comparators.md) - Comparison operators
- [Flow Control Types](enums/flow_control_types.md) - Flow control types
- [Loop Types](enums/loop_types.md) - Loop iteration types
- [Delay Types](enums/delay_types.md) - Delay calculation types

#### Status Enums
- [Step Statuses](enums/step_statuses.md) - Step execution statuses
- [Workflow Statuses](enums/workflow_statuses.md) - Workflow execution statuses

#### Event Enums
- [Step Event Names](enums/step_event_names.md) - Step lifecycle events
- [Workflow Event Names](enums/workflow_event_names.md) - Workflow lifecycle events
- [State Event Names](enums/state_event_names.md) - State operation events

#### System Enums
- [Errors and Warnings](enums/errors.md) - Error and warning messages

### Examples

#### Backend (Node.js)
- [Basic Workflow](examples/basic-workflow-node.md) - Simple workflow example
- [Data Processing Pipeline](examples/data-pipeline-node.md) - ETL pipeline example
- [API Integration](examples/api-integration-node.md) - External API integration
- [Step Hopping](examples/step-hopping-node.md) - Jumping between steps in Node
- [Persisting and Resuming a Workflow](examples/persistence-node.md) - Save to disk, reload, and resume mid-flow

#### Frontend (Browser)
- [React Form Workflow](examples/form-workflow-react.md) - Multi-step form with React
- [Vue Data Fetching](examples/data-fetching-vue.md) - Data fetching with Vue
- [Vanilla JS Animation](examples/animation-browser.md) - Animation sequencing
- [React Step Hopping](examples/step-hopping-react.md) - Jumping between steps in React
- [Persistent Checkout Wizard](examples/persistence-react.md) - Multi-page form that survives a page reload
- [Phaser Game with Enemy AI](examples/phaser-game-browser.md) - Animation sequencing and behavior AI with Phaser

## Installation

```bash
npm install micro-flow
```

## Quick Start

### Node.js Example

```javascript
import { Workflow, Step } from '@ronaldroe/micro-flow';

// Create a workflow
const workflow = new Workflow({
  name: 'my-workflow',
  steps: [
    new Step({
      name: 'fetch-data',
      callable: async () => {
        const response = await fetch('https://api.example.com/data');
        return response.json();
      }
    }),
    new Step({
      name: 'process-data',
      callable: async () => {
        console.log('Processing data...');
        return 'processed';
      }
    })
  ]
});

// Execute the workflow
await workflow.execute();
console.log('Results:', workflow.results);
```

### Browser Example

```javascript
import { Workflow, Step } from './micro-flow.js';

const workflow = new Workflow({
  name: 'browser-workflow',
  steps: [
    new Step({
      name: 'update-ui',
      callable: async () => {
        document.getElementById('status').textContent = 'Loading...';
      }
    }),
    new Step({
      name: 'fetch-data',
      callable: async () => {
        const response = await fetch('/api/data');
        return response.json();
      }
    }),
    new Step({
      name: 'render-data',
      callable: async () => {
        document.getElementById('status').textContent = 'Complete';
      }
    })
  ]
});

await workflow.execute();
```

### React Example

```javascript
import { Workflow, Step } from './micro-flow.js';
import { useState } from 'react';

function MyComponent() {
  const [data, setData] = useState(null);

  const runWorkflow = async () => {
    const workflow = new Workflow({
      name: 'data-workflow',
      steps: [
        new Step({
          name: 'fetch',
          callable: async () => {
            const res = await fetch('/api/data');
            const json = await res.json();
            setData(json);
          }
        })
      ]
    });

    await workflow.execute();
  };

  return (
    <button onClick={runWorkflow}>
      Load Data
    </button>
  );
}
```

## Key Concepts

### Workflows
Workflows are containers for steps that execute in sequence. They provide:
- Sequential step execution
- Error handling
- Pause/resume capabilities
- Event emission
- State management

### Steps
Steps are individual units of work that can:
- Execute functions
- Execute other steps or workflows
- Handle errors
- Emit lifecycle events

### State Management

> **Deprecated:** The process-wide `State` singleton is deprecated and will be removed in the next major version. State is now scoped per-workflow by default — see [Deprecation: continuing to use `State`](classes/state.md#deprecation-continuing-to-use-state) for how to keep the old, global behavior in the meantime.

Namespaced state, scoped to a workflow and the steps it owns:
- Dot-notation path access - Access data using a string representation of the same syntax JavaScript uses to access array indices and object keys. `"users[0].email"`
- Nested object support
- Array indexing
- Type-safe operations

### Events
Event-driven architecture for monitoring:
- Workflow lifecycle events
- Step lifecycle events
- Custom event handlers
- Broadcast support

### Persistence
Save a `Workflow` or `Step` — before it runs, or mid-flight (e.g. paused) — and reconstruct it later, in the same process or a different one:
- `serialize()` / `Step.hydrateSerialized()` / `Workflow.hydrateSerialized()` for JSON round-tripping
- Automatic dispatch to the correct `Step` subclass on hydration (`ConditionalStep`, `LoopStep`, `SwitchStep`, etc. all come back as themselves, not a plain `Step`)
- [`CallableRegistry`](classes/callable_registry.md) to resolve function callables by name, since raw functions can't be serialized
- `Step`/`Workflow` callables need no registry — they serialize and rehydrate recursively as their own object graph
- Function-valued conditional subjects/values, `SwitchStep` subjects, `LoopStep` iterables, and `result_per_step_function` also resolve through the registry by name
- Instance state (`setState()` data) is deliberately not serialized

## Common Patterns

### Conditional Execution

```javascript
import { ConditionalStep } from '@ronaldroe/micro-flow';

new ConditionalStep({
  name: 'check-env',
  conditional: {
    subject: process.env.NODE_ENV,
    operator: '===',
    value: 'production'
  },
  true_callable: async () => loadProdConfig(),
  false_callable: async () => loadDevConfig()
});
```

### Flow Control

```javascript
import { FlowControlStep, flow_control_types } from '@ronaldroe/micro-flow';

new FlowControlStep({
  name: 'break-on-error',
  conditional: {
    subject: errorCount,
    operator: '>',
    value: 0
  },
  flow_control_type: flow_control_types.BREAK
});
```

### Event Listening

```javascript
import { Workflow } from '@ronaldroe/micro-flow';

const workflowEvents = Workflow.events.workflow;

workflowEvents.on('workflow_complete', (data) => {
  console.log('Workflow completed:', data.name);
});
```

### Persisting and Reloading a Workflow

```javascript
import { Workflow, Step, CallableRegistry } from '@ronaldroe/micro-flow';

const registry = new CallableRegistry();
registry.register('fetchOrder', async function fetchOrder() {
  return { id: 'ORD-1', total: 42 };
});

const workflow = new Workflow({
  name: 'order-lookup',
  callable_registry: registry,
  steps: [
    new Step({ name: 'fetch', callable: registry.get('fetchOrder'), callable_registry_key: 'fetchOrder' }),
  ],
});

// Save the definition (e.g. to a database) before or after running it.
const saved = workflow.serialize();

// Reload later, in this process or a fresh one — after re-registering 'fetchOrder'.
const reloaded = Workflow.hydrateSerialized(saved, registry);
await reloaded.execute();
```

## API Reference

For detailed API documentation, see the individual class and enum pages listed in the table of contents above.

## Browser Compatibility

Micro-flow works in all modern browsers that support:
- ES6 Modules
- Async/await
- CustomEvent
- EventTarget

## Node.js Compatibility

Requires **Node.js 24+** for full ESM and native API support.

## License

See LICENSE file for details.

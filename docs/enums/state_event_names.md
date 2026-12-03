# state_event_names

Event names emitted by the `State` singleton in response to state operations. Each event is available on the `StateEvent` instance at `Workflow.events.state`.

> **Note:** These events fire only from the deprecated [`State`](../classes/state.md) singleton's own methods. Per-workflow state (`getState()`/`setState()`/`deleteState()` on a `Workflow` or `Step`) doesn't emit them, unless the workflow was created with `use_state_singleton: true`. Every listener receives `{ state }`, the singleton's whole state object. Listeners run synchronously inside the call, and `SET` fires before the value is written, so read the new value with `State.get()` after `State.set()` returns rather than from the `SET` payload.

## Table of Contents
- [Values](#values)
- [Usage](#usage)
- [Related](#related)

## Values

| Key | Value | Description |
|-----|-------|-------------|
| `SET` | `'set'` | Emitted when `State.set()` is called. |
| `DELETED` | `'deleted'` | Emitted when `State.delete()` is called. |
| `MERGE` | `'merge'` | Emitted when `State.merge()` is called. |
| `RESET` | `'reset'` | Emitted when `State.reset()` is called. |
| `FROZEN` | `'frozen'` | Emitted when `State.freeze()` is called. |
| `GET` | `'get'` | Emitted when `State.get()` is called. |
| `GET_FROM_PROPERTY_PATH` | `'get_from_property_path'` | Emitted during low-level path resolution via `State.getFromPropertyPath()`. |
| `GET_STATE` | `'get_state'` | Emitted when `State.getState()` is called. |
| `EACH` | `'each'` | Emitted for each item visited during `State.each()`. |
| `SET_TO_PROPERTY_PATH` | `'set_to_property_path'` | Emitted during low-level path writes via `State.setToPropertyPath()`. |

## Usage

```javascript
import { Workflow, State, state_event_names } from '@ronaldroe/micro-flow';

const stateEvents = Workflow.events.state;

// Using the enum constant
stateEvents.on(state_event_names.SET, () => {
  console.log('State.set() called');
});

stateEvents.on(state_event_names.DELETED, ({ state }) => {
  console.log('Path deleted; user is now:', state.user);
});

stateEvents.on(state_event_names.RESET, () => {
  console.log('State was reset to defaults');
});

stateEvents.on(state_event_names.MERGE, ({ state }) => {
  console.log('State merged; version is now:', state.version);
});

State.set('user.role', 'admin');  // triggers SET
State.delete('user.role');        // triggers DELETED
State.merge({ version: '2' });    // triggers MERGE
State.reset();                    // triggers RESET
```

Using string values directly also works:

```javascript
import { Workflow } from '@ronaldroe/micro-flow';

Workflow.events.state.on('set', () => {
  console.log('State.set() called');
});
```

## Related

- [StateEvent](../classes/events/state_event.md) — Registers and emits these events.
- [State](../classes/state.md) — The singleton that triggers these events.

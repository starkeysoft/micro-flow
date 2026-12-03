import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Workflow from '../src/classes/workflow.js';
import Step from '../src/classes/steps/step.js';
import LoopStep from '../src/classes/steps/loop_step.js';
import ConditionalStep from '../src/classes/steps/conditional_step.js';
import FlowControlStep from '../src/classes/steps/flow_control_step.js';
import SwitchStep from '../src/classes/steps/switch_step.js';
import Case from '../src/classes/steps/case.js';
import DelayStep from '../src/classes/steps/delay_step.js';
import CallableRegistry from '../src/classes/callable_registry.js';
import State from '../src/classes/state.js';
import { flow_control_types, loop_types } from '../src/enums/index.js';

describe('Workflow', () => {
  beforeEach(() => {
    // Reset state before each test
    State.reset();
    // Suppress console output during tests
    Workflow.log_suppress = true;
  });

  afterEach(() => {
    State.reset();
  });

  describe('constructor', () => {
    it('should create a workflow with default options', () => {
      const workflow = new Workflow({});
      
      expect(workflow.id).toBeDefined();
      expect(workflow.name).toContain('workflow-');
      expect(workflow.exit_on_error).toBe(false);
      expect(workflow.throw_on_empty).toBe(false);
      expect(workflow._steps).toEqual([]);
      expect(workflow.base_type).toBe('workflow');
    });

    it('should create a workflow with a custom name', () => {
      const workflow = new Workflow({ name: 'test-workflow' });
      
      expect(workflow.name).toBe('test-workflow');
    });

    it('should set exit_on_error when provided', () => {
      const workflow = new Workflow({ exit_on_error: true });
      
      expect(workflow.exit_on_error).toBe(true);
    });

    it('should set throw_on_empty when provided', () => {
      const workflow = new Workflow({ throw_on_empty: true });
      
      expect(workflow.throw_on_empty).toBe(true);
    });

    it('should add steps provided in constructor', () => {
      const step1 = new Step({ name: 'step-1', callable: async () => 'result-1' });
      const step2 = new Step({ name: 'step-2', callable: async () => 'result-2' });
      
      const workflow = new Workflow({
        name: 'test-workflow',
        steps: [step1, step2]
      });
      
      expect(workflow._steps).toHaveLength(2);
      expect(workflow._steps[0].name).toBe('step-1');
      expect(workflow._steps[1].name).toBe('step-2');
    });

    it('should register itself under the workflow key of its own state', () => {
      const workflow = new Workflow({ name: 'registered-workflow' });

      expect(workflow.getState('workflow')).toBe(workflow);
    });

    it('should set initial status to CREATED', () => {
      const workflow = new Workflow({});
      
      expect(workflow.status).toBe(State.get('statuses.workflow').CREATED);
    });

    it('should initialize timing with create_time', () => {
      const before = new Date();
      const workflow = new Workflow({});
      const after = new Date();
      
      expect(workflow.timing.create_time).toBeDefined();
      expect(workflow.timing.create_time >= before).toBe(true);
      expect(workflow.timing.create_time <= after).toBe(true);
    });
  });

  describe('use_state_singleton', () => {
    it('defaults to false, giving the workflow its own isolated state', () => {
      const workflow = new Workflow({ name: 'isolated-workflow' });

      expect(workflow.use_state_singleton).toBe(false);

      workflow.setState('custom.value', 'only-mine');

      expect(workflow.getState('custom.value')).toBe('only-mine');
      // The deprecated singleton is untouched.
      expect(State.get('custom.value')).toBeNull();
    });

    it('keeps each workflow\'s custom state independent of other workflows', () => {
      const workflowA = new Workflow({ name: 'workflow-a' });
      const workflowB = new Workflow({ name: 'workflow-b' });

      workflowA.setState('owner', 'a');
      workflowB.setState('owner', 'b');

      expect(workflowA.getState('owner')).toBe('a');
      expect(workflowB.getState('owner')).toBe('b');
    });

    it('shares its state with steps added via the constructor, addStep, addStepAtIndex, and unshiftStep', () => {
      const constructorStep = new Step({ name: 'constructor-step', callable: async () => {} });
      const addedStep = new Step({ name: 'added-step', callable: async () => {} });
      const indexedStep = new Step({ name: 'indexed-step', callable: async () => {} });
      const unshiftedStep = new Step({ name: 'unshifted-step', callable: async () => {} });

      const workflow = new Workflow({ name: 'sharing-workflow', steps: [constructorStep] });
      workflow.addStep(addedStep);
      workflow.addStepAtIndex(indexedStep, 0);
      workflow.unshiftStep(unshiftedStep);

      workflow.setState('shared.value', 'visible-everywhere');

      expect(constructorStep.getState('shared.value')).toBe('visible-everywhere');
      expect(addedStep.getState('shared.value')).toBe('visible-everywhere');
      expect(indexedStep.getState('shared.value')).toBe('visible-everywhere');
      expect(unshiftedStep.getState('shared.value')).toBe('visible-everywhere');

      addedStep.setState('set.from.step', true);
      expect(workflow.getState('set.from.step')).toBe(true);
    });

    it('propagates use_state_singleton down to every step it owns', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const step = new Step({ name: 'inherits-flag', callable: async () => {} });
      const workflow = new Workflow({ name: 'singleton-workflow', steps: [step], use_state_singleton: true });

      expect(step.use_state_singleton).toBe(true);

      step.setState('legacy.value', 'from-step');
      expect(State.get('legacy.value')).toBe('from-step');
      expect(workflow.getState('legacy.value')).toBe('from-step');

      warnSpy.mockRestore();
    });

    it('routes getState/setState/deleteState through the deprecated singleton when true, with a warning', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const workflow = new Workflow({ name: 'legacy-workflow', use_state_singleton: true });
      workflow.setState('legacy.counter', 1);

      expect(warnSpy).toHaveBeenCalled();
      expect(State.get('legacy.counter')).toBe(1);
      expect(workflow.getState('legacy.counter')).toBe(1);

      workflow.deleteState('legacy.counter');
      expect(State.get('legacy.counter')).toBeNull();

      warnSpy.mockRestore();
    });

    it('round-trips through prepareForSerialization/hydrate', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const workflow = new Workflow({ name: 'round-trip-workflow', use_state_singleton: true });

      expect(workflow.prepareForSerialization().use_state_singleton).toBe(true);

      const hydrated = Workflow.hydrate(workflow.prepareForSerialization());

      expect(hydrated.use_state_singleton).toBe(true);

      warnSpy.mockRestore();
    });
  });

  describe('path methods (parseStatePath / getStateFromPropertyPath / setStateToPropertyPath)', () => {
    it('parseStatePath should parse dot and bracket notation without touching any state', () => {
      const workflow = new Workflow({ name: 'path-parsing-workflow' });

      expect(workflow.parseStatePath('a.b.c')).toEqual(['a', 'b', 'c']);
      expect(workflow.parseStatePath('users[0].name')).toEqual(['users', '0', 'name']);
    });

    it('setStateToPropertyPath/getStateFromPropertyPath should read and write this workflow\'s own state', () => {
      const workflow = new Workflow({ name: 'low-level-path-workflow' });

      workflow.setStateToPropertyPath('foo.bar', 'baz');

      expect(workflow.getStateFromPropertyPath('foo.bar')).toBe('baz');
      // Shares the same underlying state as getState/setState.
      expect(workflow.getState('foo.bar')).toBe('baz');
    });

    it('should fall back to the deprecated State singleton when use_state_singleton is true', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const workflow = new Workflow({ name: 'legacy-path-workflow', use_state_singleton: true });
      workflow.setStateToPropertyPath('legacy.path', 'value');

      expect(warnSpy).toHaveBeenCalled();
      expect(State.get('legacy.path')).toBe('value');
      expect(workflow.getStateFromPropertyPath('legacy.path')).toBe('value');
      // parseStatePath is a pure utility - no state involved, so no deprecation warning.
      expect(workflow.parseStatePath('legacy.path')).toEqual(['legacy', 'path']);

      warnSpy.mockRestore();
    });
  });

  describe('execute', () => {
    it('should execute an empty workflow without throwing', async () => {
      const workflow = new Workflow({ name: 'empty-workflow' });
      
      const result = await workflow.execute();
      
      expect(result).toBe(workflow);
      expect(result.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(result.results).toHaveLength(1);
      expect(result.results[0].message).toBe('Workflow is empty');
    });

    it('should throw on empty workflow when throw_on_empty is true', async () => {
      const workflow = new Workflow({ throw_on_empty: true });
      
      await expect(workflow.execute()).rejects.toThrow('Cannot execute an empty workflow');
    });

    it('should execute steps in sequence', async () => {
      const order = [];
      const step1 = new Step({
        name: 'step-1',
        callable: async () => {
          order.push(1);
          return 'result-1';
        }
      });
      const step2 = new Step({
        name: 'step-2',
        callable: async () => {
          order.push(2);
          return 'result-2';
        }
      });
      
      const workflow = new Workflow({
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      expect(order).toEqual([1, 2]);
    });

    it('should collect results from all steps', async () => {
      const step1 = new Step({
        name: 'step-1',
        callable: async () => 'result-1'
      });
      const step2 = new Step({
        name: 'step-2',
        callable: async () => 'result-2'
      });
      
      const workflow = new Workflow({
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      expect(workflow.results).toHaveLength(2);
      expect(workflow.results[0].message).toBe('Success');
      expect(workflow.results[1].message).toBe('Success');
    });

    it('should emit workflow_errored (not workflow_failed) and end complete when exit_on_error is false', async () => {
      const emitted = [];
      const events = Workflow.events.workflow;
      const on_errored = (data) => emitted.push(['errored', data.step.name]);
      const on_failed = () => emitted.push(['failed']);
      events.on(Workflow.event_names.workflow.WORKFLOW_ERRORED, on_errored);
      events.on(Workflow.event_names.workflow.WORKFLOW_FAILED, on_failed);

      const workflow = new Workflow({
        exit_on_error: false,
        steps: [
          new Step({ name: 'failing-step', callable: async () => { throw new Error('Step failed'); } }),
          new Step({ name: 'success-step', callable: async () => 'success' }),
        ],
      });
      const session_id_holder = [];
      workflow.result_per_step = true;
      workflow.result_per_step_function = async () => session_id_holder.push(workflow.current_session_id);

      await workflow.execute();

      events.off(Workflow.event_names.workflow.WORKFLOW_ERRORED, on_errored);
      events.off(Workflow.event_names.workflow.WORKFLOW_FAILED, on_failed);

      expect(emitted).toEqual([['errored', 'failing-step']]);
      expect(workflow.status).toBe(Workflow.statuses.workflow.COMPLETE);
      // The session stays open across the non-fatal failure, and is closed once, at the end.
      expect(session_id_holder[0]).toBe(session_id_holder[1]);
      expect(Object.keys(workflow.sessions)).toHaveLength(1);
    });

    it('should set status to RUNNING during execution', async () => {
      let statusDuringExecution;
      const step = new Step({
        name: 'check-status',
        callable: async function() {
          const workflow = this.getState('workflow');
          statusDuringExecution = workflow.status;
        }
      });
      
      const workflow = new Workflow({ steps: [step] });
      await workflow.execute();
      
      expect(statusDuringExecution).toBe(State.get('statuses.workflow').RUNNING);
    });

    it('should set status to COMPLETE after execution', async () => {
      const step = new Step({
        name: 'simple-step',
        callable: async () => 'done'
      });
      
      const workflow = new Workflow({ steps: [step] });
      await workflow.execute();
      
      expect(workflow.status).toBe(State.get('statuses.workflow').COMPLETE);
    });

    it('should continue on error when exit_on_error is false', async () => {
      const step1 = new Step({
        name: 'failing-step',
        callable: async () => {
          throw new Error('Step failed');
        }
      });
      const step2 = new Step({
        name: 'success-step',
        callable: async () => 'success'
      });
      
      const workflow = new Workflow({
        exit_on_error: false,
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      // Both steps should have been attempted
      expect(workflow.results).toHaveLength(2);
      expect(workflow.results[0].message).toContain('failed');
      expect(workflow.results[1].message).toBe('Success');
    });

    it('should stop on error when exit_on_error is true', async () => {
      const step1 = new Step({
        name: 'failing-step',
        callable: async () => {
          throw new Error('Step failed');
        }
      });
      const step2 = new Step({
        name: 'never-reached',
        callable: async () => 'success'
      });
      
      const workflow = new Workflow({
        exit_on_error: true,
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      // Only first step should have been attempted
      expect(workflow.results).toHaveLength(1);
      expect(workflow.results[0].message).toContain('failed');
    });

    it('should handle should_break flag', async () => {
      const step1 = new Step({
        name: 'set-break',
        callable: async function() {
          const workflow = this.getState('workflow');
          workflow.should_break = true;
          return 'set break';
        }
      });
      const step2 = new Step({
        name: 'should-not-run',
        callable: async () => 'should not run'
      });
      
      const workflow = new Workflow({
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      // Only first step should execute, second should be skipped due to break
      expect(workflow.results).toHaveLength(1);
    });

    it('should handle should_skip flag', async () => {
      const results = [];
      const step1 = new Step({
        name: 'set-skip',
        callable: async function() {
          const workflow = this.getState('workflow');
          workflow.should_skip = true;
          results.push('step1');
          return 'set skip';
        }
      });
      const step2 = new Step({
        name: 'skipped',
        callable: async () => {
          results.push('step2');
          return 'should be skipped';
        }
      });
      const step3 = new Step({
        name: 'runs-after-skip',
        callable: async () => {
          results.push('step3');
          return 'runs';
        }
      });
      
      const workflow = new Workflow({
        steps: [step1, step2, step3]
      });
      
      await workflow.execute();
      
      // step2 should be skipped
      expect(results).toEqual(['step1', 'step3']);
    });

    it('should handle should_pause flag', async () => {
      const step1 = new Step({
        name: 'set-pause',
        callable: async function() {
          const workflow = this.getState('workflow');
          workflow.should_pause = true;
          return 'set pause';
        }
      });
      const step2 = new Step({
        name: 'should-not-run-yet',
        callable: async () => 'should not run yet'
      });
      
      const workflow = new Workflow({
        steps: [step1, step2]
      });
      
      await workflow.execute();
      
      // Workflow should be paused
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
      expect(workflow.results).toHaveLength(1);
    });

    it('should set parent_workflow_id on steps during execution', async () => {
      let capturedParentId;
      const step = new Step({
        name: 'capture-parent',
        callable: async function() {
          capturedParentId = this.parent_workflow_id;
        }
      });
      
      const workflow = new Workflow({ steps: [step] });
      await workflow.execute();
      
      expect(capturedParentId).toBe(workflow.id);
    });
  });

  describe('resume', () => {
    it('should resume a paused workflow', async () => {
      let step1Count = 0;
      const step1 = new Step({
        name: 'step-1-resume-test',
        callable: async function() {
          step1Count++;
          // Only pause on first execution
          if (step1Count === 1) {
            const workflow = this.getState('workflow');
            workflow.should_pause = true;
          }
          return 'step1 done';
        }
      });
      const step2 = new Step({
        name: 'step-2-resume-test',
        callable: async () => {
          return 'step2 done';
        }
      });
      
      const workflow = new Workflow({
        steps: [step1, step2]
      });
      
      // First execution pauses after step1
      await workflow.execute();
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
      
      // Resume re-executes from beginning and completes
      await workflow.resume();
      expect(workflow.status).toBe(State.get('statuses.workflow').COMPLETE);
    });

    it('should set resume_time on timing', async () => {
      // Use the pause() method instead of setting should_pause in a callable
      const step = new Step({
        name: 'simple-step',
        callable: async () => 'done'
      });
      
      const workflow = new Workflow({ steps: [step] });
      
      // Manually pause before executing
      workflow.pause();
      await workflow.execute();
      
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
      
      const before = new Date();
      await workflow.resume();
      const after = new Date();
      
      expect(workflow.timing.resume_time).toBeDefined();
      expect(workflow.timing.resume_time >= before).toBe(true);
      expect(workflow.timing.resume_time <= after).toBe(true);
    });

    it('should not re-run steps that already completed before the pause', async () => {
      let step1Calls = 0;
      let step2Calls = 0;
      const step1 = new Step({
        name: 'step-1',
        callable: async () => {
          step1Calls++;
          return 'step1 done';
        }
      });
      const step2 = new Step({
        name: 'step-2',
        callable: async function() {
          step2Calls++;
          const workflow = this.getState('workflow');
          workflow.should_pause = true;
          return 'step2 done';
        }
      });
      const step3 = new Step({
        name: 'step-3',
        callable: async () => 'step3 done'
      });

      const workflow = new Workflow({ steps: [step1, step2, step3] });

      await workflow.execute();
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
      expect(workflow.current_step).toBe(step2.id);

      await workflow.resume();

      expect(step1Calls).toBe(1);
      expect(step2Calls).toBe(1);
      expect(workflow.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(workflow.results).toHaveLength(3);
    });

    it('should resume from the step after current_step when execute() is called directly on a paused workflow', async () => {
      const executed = [];
      const step1 = new Step({
        name: 'step-1',
        callable: async function() {
          executed.push('step-1');
          const workflow = this.getState('workflow');
          workflow.should_pause = true;
        }
      });
      const step2 = new Step({
        name: 'step-2',
        callable: async () => executed.push('step-2')
      });

      const workflow = new Workflow({ steps: [step1, step2] });

      await workflow.execute();
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);

      // Calling execute() directly (not resume()) on a paused workflow should still
      // continue from where it left off, not restart from index 0.
      await workflow.execute();

      expect(executed).toEqual(['step-1', 'step-2']);
      expect(workflow.status).toBe(State.get('statuses.workflow').COMPLETE);
    });
  });

  describe('step', () => {
    it('should execute the current step and return result', async () => {
      const step = new Step({
        name: 'test-step',
        callable: async () => 'step result'
      });
      
      const workflow = new Workflow({ steps: [step] });
      workflow.current_step = step.id;
      
      const result = await workflow.step();
      
      expect(result.result).toBe('step result');
    });

    it('should throw if step fails', async () => {
      const error = new Error('Step execution error');
      const step = new Step({
        name: 'failing-step',
        callable: async () => {
          throw error;
        }
      });
      
      const workflow = new Workflow({ steps: [step] });
      workflow.current_step = step.id;
      
      await expect(workflow.step()).rejects.toThrow('Step execution error');
    });
  });

  describe('addStep', () => {
    it('should add a step to the workflow', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'new-step' });
      
      workflow.addStep(step);
      
      expect(workflow._steps).toHaveLength(1);
      expect(workflow._steps[0]).toBe(step);
    });

    it('should add step to steps_by_id', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'new-step' });
      
      workflow.addStep(step);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });

    it('should set parent_workflow_id on the step', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'new-step' });
      
      workflow.addStep(step);
      
      expect(step.parent_workflow_id).toBe(workflow.id);
    });

    it('should throw error for invalid step', () => {
      const workflow = new Workflow({});
      const invalidStep = { name: 'not-a-step' };
      
      expect(() => workflow.addStep(invalidStep)).toThrow('Invalid input. Must be an instance of Step.');
    });

    it('should initialize _steps array if undefined', () => {
      const workflow = new Workflow({});
      workflow._steps = undefined;
      
      const step = new Step({ name: 'new-step' });
      workflow.addStep(step);
      
      expect(workflow._steps).toHaveLength(1);
    });

    it('should initialize steps_by_id if undefined', () => {
      const workflow = new Workflow({});
      workflow.steps_by_id = undefined;
      
      const step = new Step({ name: 'new-step' });
      workflow.addStep(step);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });
  });

  describe('addStepAtIndex', () => {
    it('should add a step at the specified index', () => {
      const workflow = new Workflow({});
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const step3 = new Step({ name: 'step-3' });
      
      workflow.addStep(step1);
      workflow.addStep(step3);
      workflow.addStepAtIndex(step2, 1);
      
      expect(workflow._steps[0].name).toBe('step-1');
      expect(workflow._steps[1].name).toBe('step-2');
      expect(workflow._steps[2].name).toBe('step-3');
    });

    it('should add step to steps_by_id', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'inserted-step' });
      
      workflow.addStepAtIndex(step, 0);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });

    it('should set parent_workflow_id on the step', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'inserted-step' });
      
      workflow.addStepAtIndex(step, 0);
      
      expect(step.parent_workflow_id).toBe(workflow.id);
    });

    it('should initialize steps_by_id if undefined', () => {
      const workflow = new Workflow({});
      workflow.steps_by_id = undefined;
      
      const step = new Step({ name: 'new-step' });
      workflow.addStepAtIndex(step, 0);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });
  });

  describe('addSteps', () => {
    it('should add multiple steps', () => {
      const workflow = new Workflow({});
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      
      workflow.addSteps([step1, step2]);
      
      expect(workflow._steps).toHaveLength(2);
    });
  });

  describe('clearSteps', () => {
    it('should remove all steps', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const workflow = new Workflow({ steps: [step1, step2] });
      
      workflow.clearSteps();
      
      expect(workflow._steps).toHaveLength(0);
    });
  });

  describe('deleteStep', () => {
    it('should remove a step by ID', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const workflow = new Workflow({ steps: [step1, step2] });
      
      workflow.deleteStep(step1.id);
      
      expect(workflow._steps).toHaveLength(1);
      expect(workflow._steps[0].name).toBe('step-2');
    });

    it('should do nothing if step ID not found', () => {
      const step = new Step({ name: 'step-1' });
      const workflow = new Workflow({ steps: [step] });
      
      workflow.deleteStep('non-existent-id');
      
      expect(workflow._steps).toHaveLength(1);
    });
  });

  describe('deleteStepByIndex', () => {
    it('should remove a step by index', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const step3 = new Step({ name: 'step-3' });
      const workflow = new Workflow({ steps: [step1, step2, step3] });
      
      workflow.deleteStepByIndex(1);
      
      expect(workflow._steps).toHaveLength(2);
      expect(workflow._steps[0].name).toBe('step-1');
      expect(workflow._steps[1].name).toBe('step-3');
    });
  });

  describe('initializeWorkflowState', () => {
    it('should set all initial state values', () => {
      const workflow = new Workflow({});
      
      expect(workflow.results).toEqual([]);
      expect(workflow.exit_on_error).toBe(false);
      expect(workflow.current_step).toBeNull();
      expect(workflow.should_break).toBe(false);
      expect(workflow.should_continue).toBe(false);
      expect(workflow.should_pause).toBe(false);
      expect(workflow.should_skip).toBe(false);
      expect(workflow._steps).toEqual([]);
    });
  });

  describe('isEmpty', () => {
    it('should return true for empty workflow', () => {
      const workflow = new Workflow({});
      
      expect(workflow.isEmpty()).toBe(true);
    });

    it('should return false for workflow with steps', () => {
      const step = new Step({ name: 'step-1' });
      const workflow = new Workflow({ steps: [step] });
      
      expect(workflow.isEmpty()).toBe(false);
    });

    it('should return true if _steps is undefined', () => {
      const workflow = new Workflow({});
      workflow._steps = undefined;
      
      expect(workflow.isEmpty()).toBe(true);
    });
  });

  describe('markAsCreated', () => {
    it('should set create_time', () => {
      const workflow = new Workflow({});
      const before = new Date();
      
      workflow.markAsCreated();
      
      expect(workflow.timing.create_time >= before).toBe(true);
    });

    it('should return CREATED status', () => {
      const workflow = new Workflow({});
      
      const result = workflow.markAsCreated();
      
      expect(result).toBe(State.get('statuses.workflow').CREATED);
    });
  });

  describe('markAsPaused', () => {
    it('should set status to PAUSED', () => {
      const workflow = new Workflow({});
      
      workflow.markAsPaused();
      
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
    });

    it('should set pause_time', () => {
      const workflow = new Workflow({});
      const before = new Date();
      
      workflow.markAsPaused();
      
      expect(workflow.timing.pause_time >= before).toBe(true);
    });
  });

  describe('markAsResumed', () => {
    it('should set status to RUNNING', () => {
      const workflow = new Workflow({});
      
      workflow.markAsResumed();
      
      expect(workflow.status).toBe(State.get('statuses.workflow').RUNNING);
    });

    it('should set resume_time', () => {
      const workflow = new Workflow({});
      const before = new Date();
      
      workflow.markAsResumed();
      
      expect(workflow.timing.resume_time >= before).toBe(true);
    });
  });

  describe('moveStep', () => {
    it('should move a step from one index to another', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const step3 = new Step({ name: 'step-3' });
      const workflow = new Workflow({ steps: [step1, step2, step3] });
      
      workflow.moveStep(0, 2);
      
      expect(workflow._steps[0].name).toBe('step-2');
      expect(workflow._steps[1].name).toBe('step-3');
      expect(workflow._steps[2].name).toBe('step-1');
    });

    it('should move a step to the beginning', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const step3 = new Step({ name: 'step-3' });
      const workflow = new Workflow({ steps: [step1, step2, step3] });
      
      workflow.moveStep(2, 0);
      
      expect(workflow._steps[0].name).toBe('step-3');
      expect(workflow._steps[1].name).toBe('step-1');
      expect(workflow._steps[2].name).toBe('step-2');
    });
  });

  describe('pause', () => {
    it('should set should_pause flag', () => {
      const workflow = new Workflow({});
      
      workflow.pause();
      
      expect(workflow.should_pause).toBe(true);
    });

    it('should not set pause_time (only markAsPaused does)', () => {
      const workflow = new Workflow({});

      workflow.pause();

      expect(workflow.timing.pause_time).toBeNull();
    });

    it('should emit workflow_pause_requested, and workflow_paused only once the pause takes effect', async () => {
      const emitted = [];
      const events = Workflow.events.workflow;
      const on_requested = () => emitted.push('requested');
      const on_paused = () => emitted.push('paused');
      events.on(Workflow.event_names.workflow.WORKFLOW_PAUSE_REQUESTED, on_requested);
      events.on(Workflow.event_names.workflow.WORKFLOW_PAUSED, on_paused);

      const workflow = new Workflow({
        steps: [
          new Step({ name: 'step-1', callable: async () => { workflow.pause(); emitted.push('step-1 done'); } }),
          new Step({ name: 'step-2', callable: async () => 'b' }),
        ],
      });

      await workflow.execute();

      events.off(Workflow.event_names.workflow.WORKFLOW_PAUSE_REQUESTED, on_requested);
      events.off(Workflow.event_names.workflow.WORKFLOW_PAUSED, on_paused);

      expect(emitted).toEqual(['requested', 'step-1 done', 'paused']);
      expect(workflow.status).toBe(Workflow.statuses.workflow.PAUSED);
    });
  });

  describe('popStep', () => {
    it('should remove and return the last step', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const workflow = new Workflow({ steps: [step1, step2] });
      
      const popped = workflow.popStep();
      
      expect(popped.name).toBe('step-2');
      expect(workflow._steps).toHaveLength(1);
    });

    it('should return undefined for empty workflow', () => {
      const workflow = new Workflow({});
      
      const popped = workflow.popStep();
      
      expect(popped).toBeUndefined();
    });
  });

  describe('prepareResult', () => {
    it('should add result to results array', () => {
      const workflow = new Workflow({});

      workflow.prepareResult('Test message', { data: 'test' });

      expect(workflow.results).toHaveLength(1);
      expect(workflow.results[0].message).toBe('Test message');
      expect(workflow.results[0].data).toEqual({ data: 'test' });
    });

    it('should not invoke result_per_step_function when result_per_step is false', async () => {
      let callCount = 0;
      const workflow = new Workflow({
        result_per_step_function: async () => { callCount++; },
        steps: [new Step({ name: 'step-1', callable: async () => 'result' })],
      });

      await workflow.execute();

      expect(callCount).toBe(0);
    });

    it('should not invoke result_per_step_function when it is not a function', async () => {
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: 'not-a-function',
        steps: [new Step({ name: 'step-1', callable: async () => 'result' })],
      });

      await expect(workflow.execute()).resolves.toBeDefined();
      expect(workflow.results).toHaveLength(1);
    });

    it('should await result_per_step_function once per step, in order, with the workflow\'s own serialized snapshot', async () => {
      let callCount = 0;
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async (snapshot) => {
          callCount++;
          expect(snapshot.id).toBe(workflow.id);
          expect(snapshot.name).toBe(workflow.name);
          expect(snapshot.steps).toHaveLength(2);
        },
        steps: [
          new Step({ name: 'step-1', callable: async () => 'a' }),
          new Step({ name: 'step-2', callable: async () => 'b' }),
        ],
      });

      await workflow.execute();

      expect(callCount).toBe(2);
    });

    it('should pass a plain object shaped like prepareForSerialization(), not { message, data }', async () => {
      let snapshot;
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async (arg) => { snapshot = arg; },
        steps: [new Step({ name: 'step-1', callable: async () => 'a' })],
      });

      await workflow.execute();

      expect(snapshot).not.toHaveProperty('message');
      expect(snapshot).not.toHaveProperty('data');
      expect(Object.keys(snapshot)).toEqual(Object.keys(workflow.prepareForSerialization()));
    });

    it('should invoke result_per_step_function before the current step\'s result is pushed onto results', async () => {
      // Checked synchronously inside the callback, not by holding onto the snapshot -
      // `snapshot.results` is the same array reference as `workflow.results` (not a
      // copy), so it keeps mutating after the callback returns; only a read taken
      // during the callback's own synchronous execution reflects the count at call time.
      const lengthsAtCallTime = [];
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async (snapshot) => {
          lengthsAtCallTime.push(snapshot.results.length);
        },
        steps: [
          new Step({ name: 'step-1', callable: async () => 'a' }),
          new Step({ name: 'step-2', callable: async () => 'b' }),
        ],
      });

      await workflow.execute();

      expect(lengthsAtCallTime).toEqual([0, 1]);
      expect(workflow.results).toHaveLength(2);
    });

    it('should invoke result_per_step_function for a failed step, with status already "failed" in the snapshot', async () => {
      let snapshot;
      const workflow = new Workflow({
        exit_on_error: true,
        result_per_step: true,
        result_per_step_function: async (arg) => { snapshot = arg; },
        steps: [
          new Step({ name: 'failing-step', callable: async () => { throw new Error('boom'); } }),
        ],
      });

      await workflow.execute();

      expect(snapshot).toBeDefined();
      // markAsFailed() runs before prepareResult() on the failure path, so the
      // snapshot already reflects the failed status - unlike the success path,
      // where the workflow is still "running" at snapshot time.
      expect(snapshot.status).toBe(State.get('statuses.workflow').FAILED);
    });

    it('should share live object/array references (results, sessions, timing) rather than deep-cloning them', async () => {
      const snapshots = [];
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async (snapshot) => { snapshots.push(snapshot); },
        steps: [
          new Step({ name: 'step-1', callable: async () => 'a' }),
          new Step({ name: 'step-2', callable: async () => 'b' }),
        ],
      });

      await workflow.execute();

      // Both snapshots' `results` point at the same live array, so inspecting them
      // after the fact shows the final state for both, not what existed at call time.
      expect(snapshots[0].results).toBe(snapshots[1].results);
      expect(snapshots[0].results).toBe(workflow.results);
      expect(snapshots[0].results).toHaveLength(2);
    });

    it('should propagate a rejection from result_per_step_function', async () => {
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async () => { throw new Error('callback failed'); },
        steps: [new Step({ name: 'step-1', callable: async () => 'a' })],
      });

      await expect(workflow.execute()).rejects.toThrow('callback failed');
    });

    it('should serialize result_per_step and a registry reference to result_per_step_function', () => {
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async function onStep() {},
      });

      const serialized = workflow.prepareForSerialization();

      expect(serialized.result_per_step).toBe(true);
      expect(serialized.result_per_step_function).toEqual({ type: 'function', value: 'onStep' });
    });

    it('should serialize result_per_step_function by its registry key when set', () => {
      const workflow = new Workflow({
        result_per_step: true,
        result_per_step_function: async function onStep() {},
        result_per_step_function_registry_key: 'persist',
      });

      expect(workflow.prepareForSerialization().result_per_step_function).toEqual({ type: 'function', value: 'persist' });
    });

    it('should not include instance state in the serialized workflow', () => {
      const workflow = new Workflow({});
      workflow.setState('secret', 'value');

      const serialized = workflow.prepareForSerialization();

      expect(serialized.state).toBeUndefined();
      expect(JSON.stringify(serialized)).not.toContain('secret');
    });
  });

  describe('pushStep', () => {
    it('should add a step to the end', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'pushed-step' });
      
      workflow.pushStep(step);
      
      expect(workflow._steps).toHaveLength(1);
      expect(workflow._steps[0].name).toBe('pushed-step');
    });
  });

  describe('pushSteps', () => {
    it('should add multiple steps to the end', () => {
      const workflow = new Workflow({});
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      
      workflow.pushSteps([step1, step2]);
      
      expect(workflow._steps).toHaveLength(2);
    });
  });

  describe('shiftStep', () => {
    it('should remove and return the first step', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const workflow = new Workflow({ steps: [step1, step2] });
      
      const shifted = workflow.shiftStep();
      
      expect(shifted.name).toBe('step-1');
      expect(workflow._steps).toHaveLength(1);
      expect(workflow._steps[0].name).toBe('step-2');
    });

    it('should return undefined for empty workflow', () => {
      const workflow = new Workflow({});
      
      const shifted = workflow.shiftStep();
      
      expect(shifted).toBeUndefined();
    });
  });

  describe('unshiftStep', () => {
    it('should add a step to the beginning', () => {
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      const workflow = new Workflow({ steps: [step2] });
      
      workflow.unshiftStep(step1);
      
      expect(workflow._steps).toHaveLength(2);
      expect(workflow._steps[0].name).toBe('step-1');
      expect(workflow._steps[1].name).toBe('step-2');
    });

    it('should add step to steps_by_id', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'new-step' });
      
      workflow.unshiftStep(step);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });

    it('should set parent_workflow_id on the step', () => {
      const workflow = new Workflow({});
      const step = new Step({ name: 'new-step' });
      
      workflow.unshiftStep(step);
      
      expect(step.parent_workflow_id).toBe(workflow.id);
    });

    it('should throw error for invalid step', () => {
      const workflow = new Workflow({});
      const invalidStep = { name: 'not-a-step' };
      
      expect(() => workflow.unshiftStep(invalidStep)).toThrow('Invalid step type');
    });

    it('should initialize steps_by_id if undefined', () => {
      const workflow = new Workflow({});
      workflow.steps_by_id = undefined;
      
      const step = new Step({ name: 'new-step' });
      workflow.unshiftStep(step);
      
      expect(workflow.steps_by_id[step.id]).toBe(step);
    });
  });

  describe('steps getter', () => {
    it('should return _steps array', () => {
      const step = new Step({ name: 'step-1' });
      const workflow = new Workflow({ steps: [step] });
      
      expect(workflow.steps).toBe(workflow._steps);
    });
  });

  describe('steps setter', () => {
    it('should add steps via setter', () => {
      const workflow = new Workflow({});
      const step1 = new Step({ name: 'step-1' });
      const step2 = new Step({ name: 'step-2' });
      
      workflow.steps = [step1, step2];
      
      expect(workflow._steps).toHaveLength(2);
    });

    it('should throw error for invalid step in array', () => {
      const workflow = new Workflow({});
      const validStep = new Step({ name: 'valid' });
      const invalidStep = { name: 'invalid' };
      
      expect(() => {
        workflow.steps = [validStep, invalidStep];
      }).toThrow('Invalid input. Must be an instance of Step.');
    });
  });

  describe('integration tests', () => {
    it('should execute a complex workflow with multiple steps', async () => {
      const results = [];
      
      const step1 = new Step({
        name: 'fetch-data',
        callable: async () => {
          results.push('fetched');
          return { data: [1, 2, 3] };
        }
      });
      
      const step2 = new Step({
        name: 'process-data',
        callable: async () => {
          results.push('processed');
          return { processed: true };
        }
      });
      
      const step3 = new Step({
        name: 'save-data',
        callable: async () => {
          results.push('saved');
          return { saved: true };
        }
      });
      
      const workflow = new Workflow({
        name: 'data-pipeline',
        steps: [step1, step2, step3]
      });
      
      await workflow.execute();
      
      expect(results).toEqual(['fetched', 'processed', 'saved']);
      expect(workflow.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(workflow.results).toHaveLength(3);
    });

    it('should handle nested workflows', async () => {
      const innerStep = new Step({
        name: 'inner-step',
        callable: async () => 'inner result'
      });
      
      const innerWorkflow = new Workflow({
        name: 'inner-workflow',
        steps: [innerStep]
      });
      
      const outerStep = new Step({
        name: 'outer-step',
        callable: innerWorkflow
      });
      
      const outerWorkflow = new Workflow({
        name: 'outer-workflow',
        steps: [outerStep]
      });
      
      await outerWorkflow.execute();
      
      expect(outerWorkflow.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(innerWorkflow.status).toBe(State.get('statuses.workflow').COMPLETE);
    });

    it('should handle dynamic step addition during execution', async () => {
      const results = [];
      
      const step1 = new Step({
        name: 'step-1',
        callable: async function() {
          results.push('step1');
          const workflow = this.getState('workflow');
          const dynamicStep = new Step({
            name: 'dynamic-step',
            callable: async () => {
              results.push('dynamic');
              return 'dynamic result';
            }
          });
          workflow.addStep(dynamicStep);
          return 'step1 result';
        }
      });
      
      const workflow = new Workflow({
        steps: [step1]
      });
      
      await workflow.execute();
      
      expect(results).toEqual(['step1', 'dynamic']);
      expect(workflow._steps).toHaveLength(2);
    });
  });

  describe('sessions', () => {
    it('should create a session when workflow executes', async () => {
      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();

      expect(Object.keys(workflow.sessions)).toHaveLength(1);
    });

    it('should store session snapshot on completion', async () => {
      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();

      const sessionId = Object.keys(workflow.sessions)[0];
      const session = workflow.sessions[sessionId];

      expect(session.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(session.results).toEqual(workflow.results);
      expect(session.timing).toBeDefined();
      expect(session.closed_at).toBeInstanceOf(Date);
    });

    it('should store session snapshot on failure', async () => {
      const step = new Step({
        name: 'failing-step',
        callable: async () => { throw new Error('fail'); }
      });
      const workflow = new Workflow({ steps: [step], exit_on_error: true });

      await workflow.execute();

      const sessionId = Object.keys(workflow.sessions)[0];
      const session = workflow.sessions[sessionId];

      expect(session.status).toBe(State.get('statuses.workflow').FAILED);
      expect(session.closed_at).toBeInstanceOf(Date);
    });

    it('should clear current_session_id after completion', async () => {
      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();

      expect(workflow.current_session_id).toBeNull();
    });

    it('should reuse session id when resuming from pause', async () => {
      let pauseOnFirst = true;
      const step1 = new Step({
        name: 'step-1',
        callable: async function() {
          if (pauseOnFirst) {
            const wf = this.getState('workflow');
            wf.pause();
            pauseOnFirst = false;
          }
          return 'result-1';
        }
      });
      const step2 = new Step({ name: 'step-2', callable: async () => 'result-2' });
      const workflow = new Workflow({ steps: [step1, step2] });

      await workflow.execute();
      const sessionIdAfterPause = workflow.current_session_id;

      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
      expect(sessionIdAfterPause).not.toBeNull();

      await workflow.resume();

      const sessionIds = Object.keys(workflow.sessions);
      expect(sessionIds).toHaveLength(1);
      expect(sessionIds[0]).toBe(sessionIdAfterPause);
    });

    it('should not close session when pausing', async () => {
      const step = new Step({
        name: 'step-1',
        callable: async function() {
          const wf = this.getState('workflow');
          wf.pause();
          return 'result';
        }
      });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();

      expect(workflow.current_session_id).not.toBeNull();
      expect(workflow.status).toBe(State.get('statuses.workflow').PAUSED);
    });

    it('should not error when closeCurrentSession called with no active session', () => {
      const workflow = new Workflow({});
      workflow.current_session_id = null;

      expect(() => workflow.closeCurrentSession()).not.toThrow();
    });

    it('should create separate sessions for multiple executions', async () => {
      // Workflow should support being re-run with same steps
      let callCount = 0;
      const step = new Step({ 
        name: 'step-1', 
        callable: async () => {
          callCount++;
          return `result-${callCount}`;
        }
      });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();
      expect(Object.keys(workflow.sessions)).toHaveLength(1);

      // Create a new workflow for second execution 
      const step2 = new Step({ name: 'step-2', callable: async () => 'result' });
      const workflow2 = new Workflow({ steps: [step2] });
      
      await workflow2.execute();
      expect(Object.keys(workflow2.sessions)).toHaveLength(1);
      
      // Each workflow has its own session
      const allSessionIds = [...Object.keys(workflow.sessions), ...Object.keys(workflow2.sessions)];
      expect(new Set(allSessionIds).size).toBe(2);
    });

    it('should not create circular references in session snapshot', async () => {
      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();

      const sessionId = Object.keys(workflow.sessions)[0];
      const session = workflow.sessions[sessionId];

      expect(session.sessions).toBeUndefined();
      expect(() => JSON.stringify(session)).not.toThrow();
    });
  });

  describe('prepareForSerialization / serialize / toJSON', () => {
    it('should include core workflow metadata', async () => {
      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const workflow = new Workflow({ name: 'meta-workflow', steps: [step] });

      const serialized = workflow.prepareForSerialization();

      expect(serialized).toMatchObject({
        id: workflow.id,
        current_session_id: workflow.current_session_id,
        current_step: workflow.current_step,
        exit_on_error: false,
        name: 'meta-workflow',
        status: State.get('statuses.workflow').CREATED,
        throw_on_empty: false,
      });
      expect(serialized.steps).toEqual([step.prepareForSerialization()]);
    });

    it('should include current_step so a resume can be reconstructed after reload', async () => {
      const step1 = new Step({
        name: 'step-1',
        callable: async function() {
          const workflow = this.getState('workflow');
          workflow.should_pause = true;
        }
      });
      const step2 = new Step({ name: 'step-2', callable: async () => 'done' });
      const workflow = new Workflow({ steps: [step1, step2] });

      await workflow.execute();

      expect(workflow.prepareForSerialization().current_step).toBe(step1.id);
    });

    it('toJSON should return the same shape as prepareForSerialization', () => {
      const workflow = new Workflow({ name: 'json-workflow' });

      expect(workflow.toJSON()).toEqual(workflow.prepareForSerialization());
    });

    it('should be used automatically by JSON.stringify', () => {
      const workflow = new Workflow({ name: 'auto-json-workflow' });

      // Round-trip both sides through JSON so Date fields compare as strings on both.
      expect(JSON.parse(JSON.stringify(workflow))).toEqual(
        JSON.parse(JSON.stringify(workflow.prepareForSerialization()))
      );
    });

    it('serialize() should return a JSON string matching prepareForSerialization', () => {
      const step = new Step({ name: 'step-1', callable: async function namedCallable() {} });
      const workflow = new Workflow({ name: 'serialize-workflow', steps: [step] });

      expect(JSON.parse(workflow.serialize())).toEqual(
        JSON.parse(JSON.stringify(workflow.prepareForSerialization()))
      );
    });
  });

  describe('running more than once', () => {
    it('should execute again after completing, starting a fresh session', async () => {
      let runs = 0;
      const workflow = new Workflow({ steps: [new Step({ name: 'a', callable: async () => ++runs })] });

      await workflow.execute();
      await workflow.execute();

      expect(runs).toBe(2);
      expect(workflow.status).toBe(Workflow.statuses.workflow.COMPLETE);
      expect(workflow.results).toHaveLength(1);
      expect(Object.values(workflow.sessions)).toHaveLength(2);
      expect(Object.values(workflow.sessions).every(session => session.results.length === 1)).toBe(true);
    });

    it('should not carry a break from one run into the next', async () => {
      let break_now = true;
      let second_ran = 0;
      const workflow = new Workflow({
        steps: [
          new FlowControlStep({
            flow_control_type: flow_control_types.BREAK,
            conditional: { subject: () => break_now, operator: '===', value: true },
          }),
          new Step({ name: 'second', callable: async () => ++second_ran }),
        ],
      });

      await workflow.execute();
      break_now = false;
      await workflow.execute();

      expect(second_ran).toBe(1);
    });

    it('should work as the body of a LoopStep', async () => {
      let runs = 0;
      const body = new Workflow({ name: 'body', steps: [new Step({ name: 'inc', callable: async () => ++runs })] });
      const loop = new LoopStep({ loop_type: loop_types.FOR, iterations: 3, callable: body });

      await loop.execute();

      expect(runs).toBe(3);
      expect(loop.status).toBe('complete');
    });

    it('should give a step its full retry budget on every run', async () => {
      let calls = 0;
      const step = new Step({
        name: 'flaky',
        max_retries: 1,
        // Fails on the first attempt of every run
        callable: async () => { calls++; if (calls % 2 === 1) throw new Error('flaky'); return 'ok'; },
      });
      const workflow = new Workflow({ steps: [step] });

      await workflow.execute();
      await workflow.execute();

      expect(calls).toBe(4);
      expect(step.status).toBe('complete');
      expect(step.retry_count).toBe(1);
    });

    it('should reset a LoopStep\'s results on each run', async () => {
      const loop = new LoopStep({ loop_type: loop_types.FOR, iterations: 2, callable: async () => 'x' });

      await loop.execute();
      await loop.execute();

      expect(loop.results).toEqual(['x', 'x']);
    });
  });

  describe('nested failures', () => {
    const failingWorkflow = () => new Workflow({
      name: 'inner',
      exit_on_error: true,
      steps: [new Step({ name: 'boom', callable: async () => { throw new Error('boom'); } })],
    });
    const failingStep = () => new Step({ name: 'boom', callable: async () => { throw new Error('boom'); } });

    it('should fail a Step whose nested workflow fails', async () => {
      const step = new Step({ name: 'outer', callable: failingWorkflow() });

      await step.execute();

      expect(step.status).toBe('failed');
      expect(step.errors.at(-1).message).toBe('boom');
    });

    it('should retry a Step whose nested step fails', async () => {
      let calls = 0;
      const inner = new Step({ name: 'inner', callable: async () => { calls++; throw new Error('boom'); } });
      const step = new Step({ name: 'outer', max_retries: 1, callable: inner });

      await step.execute();

      expect(calls).toBe(2);
      expect(step.status).toBe('failed');
    });

    it('should fail a LoopStep whose nested workflow fails', async () => {
      const loop = new LoopStep({ loop_type: loop_types.FOR, iterations: 2, callable: failingWorkflow() });

      await loop.execute();

      expect(loop.status).toBe('failed');
    });

    it('should fail a ConditionalStep whose branch step fails', async () => {
      const step = new ConditionalStep({
        conditional: { subject: 1, operator: '===', value: 1 },
        true_callable: failingStep(),
      });

      await step.execute();

      expect(step.status).toBe('failed');
    });

    it('should fail a SwitchStep whose matched case fails', async () => {
      const step = new SwitchStep({
        subject: 'a',
        cases: [new Case({ conditional: { operator: '===', value: 'a' }, callable: failingWorkflow() })],
      });

      await step.execute();

      expect(step.status).toBe('failed');
    });

    it('should fail a SwitchStep whose default step fails', async () => {
      const step = new SwitchStep({ subject: 'z', cases: [], default_callable: failingStep() });

      await step.execute();

      expect(step.status).toBe('failed');
    });

    it('should not fail when the nested workflow only errored (exit_on_error: false)', async () => {
      const inner = new Workflow({
        exit_on_error: false,
        steps: [new Step({ name: 'boom', callable: async () => { throw new Error('boom'); } })],
      });
      const step = new Step({ name: 'outer', callable: inner });

      await step.execute();

      expect(inner.status).toBe('complete');
      expect(step.status).toBe('complete');
    });
  });

  describe('max_timeout_ms / max_retries on step subclasses', () => {
    it.each([
      ['LogicStep-based ConditionalStep', () => new ConditionalStep({ max_timeout_ms: 5, max_retries: 2 })],
      ['LoopStep', () => new LoopStep({ loop_type: loop_types.FOR, max_timeout_ms: 5, max_retries: 2 })],
      ['FlowControlStep', () => new FlowControlStep({ max_timeout_ms: 5, max_retries: 2 })],
      ['SwitchStep', () => new SwitchStep({ max_timeout_ms: 5, max_retries: 2 })],
      ['Case', () => new Case({ max_timeout_ms: 5, max_retries: 2 })],
      ['DelayStep', () => new DelayStep({ max_timeout_ms: 5, max_retries: 2 })],
    ])('%s should accept them and keep them through hydration', (_, make) => {
      const step = make();

      expect(step.max_timeout_ms).toBe(5);
      expect(step.max_retries).toBe(2);

      // Default callables get inferred names ("callable", "true_callable", ...), so register those.
      const registry = new CallableRegistry();
      for (const key of ['callable', 'true_callable', 'false_callable', 'default_callable']) {
        registry.register(key, async () => {});
      }

      const hydrated = Step.hydrateSerialized(step.serialize(), registry);
      expect(hydrated.max_timeout_ms).toBe(5);
      expect(hydrated.max_retries).toBe(2);
    });

    it('should keep the 30s default for non-delay steps, and no timeout for DelayStep', () => {
      expect(new LoopStep({ loop_type: loop_types.FOR }).max_timeout_ms).toBe(30000);
      expect(new DelayStep({}).max_timeout_ms).toBeNull();
    });

    it('should not time out when max_timeout_ms is null', async () => {
      vi.useFakeTimers();
      const step = new Step({
        max_timeout_ms: null,
        callable: async () => new Promise(resolve => setTimeout(resolve, 60000, 'slow')),
      });

      const promise = step.execute();
      await vi.advanceTimersByTimeAsync(60000);
      await promise;
      vi.useRealTimers();

      expect(step.status).toBe('complete');
      expect(step.result).toBe('slow');
    });
  });

  describe('emitting a finished workflow', () => {
    it("should keep its steps' timing even though sessions/results share those objects", async () => {
      const workflow = new Workflow({ steps: [new Step({ name: 'a', callable: async () => 1 })] });
      await workflow.execute();

      let payload;
      Workflow.events.workflow.once('probe', (data) => { payload = data; });
      Workflow.events.workflow.emit('probe', workflow);

      expect(Object.keys(payload.sessions)).toHaveLength(1);
      expect(payload.steps[0].timing.execution_time_ms).toEqual(expect.any(Number));
    });
  });

  describe('flow control event payloads', () => {
    it.each([
      [flow_control_types.SKIP, 'WORKFLOW_STEP_SKIPPED'],
      [flow_control_types.BREAK, 'WORKFLOW_BREAK_EXECUTED'],
    ])('should emit { workflow, step } for %s, with the affected step', async (flow_control_type, event_key) => {
      let payload;
      const events = Workflow.events.workflow;
      const listener = (data) => { payload = data; };
      events.on(Workflow.event_names.workflow[event_key], listener);

      const workflow = new Workflow({
        name: 'flow-control-payload',
        steps: [
          new FlowControlStep({
            flow_control_type,
            conditional: { subject: 1, operator: '===', value: 1 },
          }),
          new Step({ name: 'affected-step', callable: async () => 'x' }),
        ],
      });

      await workflow.execute();
      events.off(Workflow.event_names.workflow[event_key], listener);

      expect(payload.workflow.name).toBe('flow-control-payload');
      expect(payload.step.name).toBe('affected-step');
    });
  });

  describe('hydrate / hydrateSerialized', () => {
    it('should restore result_per_step and resolve result_per_step_function from the registry', async () => {
      const calls = [];
      const registry = new CallableRegistry();
      registry.register('onStep', async function onStep(snapshot) { calls.push(snapshot.name); });
      registry.register('stepOne', async function stepOne() { return 'a'; });

      const original = new Workflow({
        name: 'rps',
        result_per_step: true,
        result_per_step_function: registry.get('onStep'),
        steps: [new Step({ name: 's1', callable: registry.get('stepOne') })],
      });

      const hydrated = Workflow.hydrateSerialized(original.serialize(), registry);

      expect(hydrated.result_per_step).toBe(true);
      expect(hydrated.result_per_step_function).toBe(registry.get('onStep'));

      await hydrated.execute();
      expect(calls).toEqual(['rps']);
    });

    it('should warn and leave result_per_step_function null when it is not in the registry', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const original = new Workflow({
        result_per_step: true,
        result_per_step_function: async function missing() {},
      });

      const hydrated = Workflow.hydrateSerialized(original.serialize(), new CallableRegistry());

      expect(hydrated.result_per_step_function).toBeNull();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });

    it('should throw when hydrateSerialized is given a non-string', () => {
      expect(() => Workflow.hydrateSerialized({ not: 'a string' })).toThrow(
        'Invalid serialized workflow. Must be a string.'
      );
    });

    it('should throw when hydrate is given null', () => {
      expect(() => Workflow.hydrate(null)).toThrow('Invalid parsed workflow. Must be a valid object.');
    });

    it('should throw when hydrate is given a non-object', () => {
      expect(() => Workflow.hydrate('not an object')).toThrow('Invalid parsed workflow. Must be a valid object.');
    });

    it('should preserve the original workflow id, not generate a new one', () => {
      const original = new Workflow({ name: 'id-preserving-workflow' });

      const hydrated = Workflow.hydrate(original.prepareForSerialization());

      expect(hydrated.id).toBe(original.id);
    });

    it('should register itself under the workflow key of its own state using its real (restored) id', () => {
      const original = new Workflow({ name: 'registry-workflow' });

      const hydrated = Workflow.hydrate(original.prepareForSerialization());

      expect(hydrated.getState('workflow')).toBe(hydrated);
      expect(hydrated.getState('workflow').id).toBe(hydrated.id);
    });

    it('should set each step\'s parent_workflow_id to the real (restored) workflow id', () => {
      const registry = new CallableRegistry();
      registry.register('callable', async () => 'result');

      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const original = new Workflow({ name: 'parent-id-workflow', steps: [step] });

      const hydrated = Workflow.hydrate(original.prepareForSerialization(), registry);

      hydrated.steps.forEach((hydratedStep) => {
        expect(hydratedStep.parent_workflow_id).toBe(hydrated.id);
      });
    });

    it('should restore current_step, status, timing, and results', async () => {
      const registry = new CallableRegistry();
      registry.register('callable', async () => 'done');

      const step1 = new Step({
        name: 'step-1',
        // Note: this callable's inferred name would collide with step2's below
        // ("callable", from being assigned to the `callable:` object key) - give
        // it an explicit name so hydration resolves each independently.
        callable: async function pauseStep() {
          const workflow = this.getState('workflow');
          workflow.should_pause = true;
        }
      });
      const step2 = new Step({ name: 'step-2', callable: async () => 'done' });
      const original = new Workflow({ steps: [step1, step2] });

      registry.register('pauseStep', step1._callable);

      await original.execute();

      const hydrated = Workflow.hydrate(original.prepareForSerialization(), registry);

      expect(hydrated.current_step).toBe(step1.id);
      expect(hydrated.status).toBe(State.get('statuses.workflow').PAUSED);
      expect(hydrated.results).toEqual(original.results);
      expect(hydrated.timing).toEqual(original.timing);
    });

    it('should restore sessions', async () => {
      const registry = new CallableRegistry();
      registry.register('callable', async () => 'result');

      const step = new Step({ name: 'step-1', callable: async () => 'result' });
      const original = new Workflow({ steps: [step] });

      await original.execute();

      const hydrated = Workflow.hydrate(original.prepareForSerialization(), registry);

      expect(hydrated.sessions).toEqual(original.sessions);
    });

    it('should rebuild steps as their original subclass, not plain Step', () => {
      const registry = new CallableRegistry();
      registry.register('perIteration', async function perIteration() {});
      registry.register('true_callable', async () => {});
      registry.register('false_callable', async () => {});
      registry.register('callable', async () => 'x');

      const original = new Workflow({
        steps: [
          new LoopStep({ loop_type: loop_types.FOR, iterations: 1, callable: registry.get('perIteration') }),
          new ConditionalStep({ conditional: { subject: true, operator: '===', value: true } }),
          new Step({ name: 'plain-step', callable: async () => 'x' }),
        ],
      });

      const hydrated = Workflow.hydrate(original.prepareForSerialization(), registry);

      expect(hydrated.steps.map((s) => s.constructor)).toEqual([LoopStep, ConditionalStep, Step]);
    });

    it('should round-trip a paused workflow through hydrateSerialized and resume() without re-running completed steps', async () => {
      const registry = new CallableRegistry();
      let step1Calls = 0;
      let step2Calls = 0;
      let step3Calls = 0;

      registry.register('step1Fn', async function step1Fn() {
        step1Calls++;
        return 'step1 done';
      });
      registry.register('step2Fn', async function step2Fn() {
        step2Calls++;
        const workflow = this.getState('workflow');
        workflow.should_pause = true;
        return 'step2 done';
      });
      registry.register('step3Fn', async function step3Fn() {
        step3Calls++;
        return 'step3 done';
      });

      const original = new Workflow({
        name: 'persisted-workflow',
        callable_registry: registry,
        steps: [
          new Step({ name: 'step-1', callable: registry.get('step1Fn'), callable_registry_key: 'step1Fn' }),
          new Step({ name: 'step-2', callable: registry.get('step2Fn'), callable_registry_key: 'step2Fn' }),
          new Step({ name: 'step-3', callable: registry.get('step3Fn'), callable_registry_key: 'step3Fn' }),
        ],
      });

      await original.execute();
      expect(original.status).toBe(State.get('statuses.workflow').PAUSED);

      const serialized = original.serialize();

      // Simulate a fresh process: rebuild the registry, reload from the JSON string.
      const freshRegistry = new CallableRegistry();
      freshRegistry.register('step1Fn', async function step1Fn() { step1Calls++; return 'step1 done'; });
      freshRegistry.register('step2Fn', async function step2Fn() {
        step2Calls++;
        const workflow = this.getState('workflow');
        workflow.should_pause = true;
        return 'step2 done';
      });
      freshRegistry.register('step3Fn', async function step3Fn() { step3Calls++; return 'step3 done'; });

      const reloaded = Workflow.hydrateSerialized(serialized, freshRegistry);
      expect(reloaded.status).toBe(State.get('statuses.workflow').PAUSED);

      await reloaded.resume();

      expect(reloaded.status).toBe(State.get('statuses.workflow').COMPLETE);
      expect(reloaded.results).toHaveLength(3);
      expect(step1Calls).toBe(1);
      expect(step2Calls).toBe(1);
      expect(step3Calls).toBe(1);
    });
  });
});

describe('Workflow.log_suppress', () => {
  let log_spy;

  beforeEach(() => {
    State.reset();
    log_spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    Workflow.log_suppress = true;
    log_spy.mockRestore();
    State.reset();
  });

  it('logs status changes to the console when false', async () => {
    Workflow.log_suppress = false;
    const workflow = new Workflow({ name: 'logged', steps: [new Step({ callable: async () => 1 })] });

    await workflow.execute();

    expect(log_spy).toHaveBeenCalled();
  });

  it('skips console output but still emits events when true', async () => {
    Workflow.log_suppress = true;
    const listener = vi.fn();
    Workflow.events.workflow.on(Workflow.event_names.workflow.WORKFLOW_COMPLETE, listener);
    const workflow = new Workflow({ name: 'quiet', steps: [new Step({ callable: async () => 1 })] });

    await workflow.execute();

    expect(log_spy).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalled();
    Workflow.events.workflow.off(Workflow.event_names.workflow.WORKFLOW_COMPLETE, listener);
  });

  it('is shared by Base and every subclass', () => {
    Step.log_suppress = false;
    expect(Workflow.log_suppress).toBe(false);
    Workflow.log_suppress = true;
    expect(Step.log_suppress).toBe(true);
  });

  it('still honors the deprecated State flag', async () => {
    Workflow.log_suppress = false;
    State.set('log_suppress', true);
    const workflow = new Workflow({ name: 'legacy-quiet', steps: [new Step({ callable: async () => 1 })] });

    await workflow.execute();

    expect(log_spy).not.toHaveBeenCalled();
  });
});

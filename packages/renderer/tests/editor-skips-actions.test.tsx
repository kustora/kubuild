// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createBlankDocument, type RenderContext } from '@kubuild/core';
import type { ActionPipeline, Node, PageDocument } from '@kubuild/schema';
import { KubuildRenderer } from '../src/renderer';
import { executeNodeActions } from '../src/action-dispatcher';
import {
  FormRuntimeProvider,
  RenderContextProvider,
  useFormRuntime,
  type FormRuntimeContextValue,
} from '../src/index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigateTo = (url: string): ActionPipeline => ({
  id: 'go',
  trigger: 'click',
  enabled: true,
  steps: [{ id: 's1', type: 'navigate', payload: { url } }],
});

function pageWithButton(actions: ActionPipeline[]): PageDocument {
  const doc = createBlankDocument('Actions');
  const button: Node = { id: 'buy', type: 'button', props: { label: 'Beli sekarang' }, actions };
  doc.document.children = [button];
  return doc;
}

describe('editor canvas never runs page actions (STORA-677)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.location.hash = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.location.hash = '';
  });

  const clickBuy = async () => {
    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Beli sekarang',
    )!;
    await act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  it('editor: a click selects the node and does not navigate', async () => {
    const onNodeClick = vi.fn();
    const onActionDispatch = vi.fn();
    act(() =>
      root.render(
        <KubuildRenderer
          document={pageWithButton([navigateTo('#checkout')])}
          mode="editor"
          onNodeClick={onNodeClick}
          onActionDispatch={onActionDispatch}
        />,
      ),
    );
    await clickBuy();
    expect(onNodeClick).toHaveBeenCalledWith('buy', expect.anything());
    expect(window.location.hash).toBe('');
    expect(onActionDispatch).not.toHaveBeenCalled();
  });

  it('runtime: the same click runs the pipeline', async () => {
    const onActionDispatch = vi.fn();
    act(() =>
      root.render(
        <KubuildRenderer
          document={pageWithButton([navigateTo('#checkout')])}
          mode="runtime"
          onActionDispatch={onActionDispatch}
        />,
      ),
    );
    await clickBuy();
    expect(window.location.hash).toBe('#checkout');
    expect(onActionDispatch).toHaveBeenCalledWith('navigate', expect.anything(), 'buy');
  });

  it('a host context saying runtime does not override an editor render', async () => {
    const onActionDispatch = vi.fn();
    act(() =>
      root.render(
        <KubuildRenderer
          document={pageWithButton([navigateTo('#checkout')])}
          mode="editor"
          context={{ renderMode: 'runtime' }}
          onActionDispatch={onActionDispatch}
        />,
      ),
    );
    await clickBuy();
    expect(window.location.hash).toBe('');
    expect(onActionDispatch).not.toHaveBeenCalled();
  });
});

describe('executeNodeActions editor guard', () => {
  const node: Node = { id: 'n', type: 'button', actions: [navigateTo('#x')] };

  beforeEach(() => {
    window.location.hash = '';
  });

  it.each([
    ['explicit mode', { mode: 'editor' as const }],
    ['context.renderMode', { context: { renderMode: 'editor' } as RenderContext }],
  ])('skips every trigger in the editor (%s)', async (_label, extra) => {
    for (const trigger of ['click', 'expire', 'change', 'hover']) {
      const n: Node = { ...node, actions: [{ ...navigateTo('#x'), trigger }] };
      await expect(executeNodeActions({ node: n, trigger, ...extra })).resolves.toEqual({
        executed: false,
        success: true,
        skipped: 'editor',
      });
    }
    expect(window.location.hash).toBe('');
  });

  it('does not report a skip when nothing matches the trigger', async () => {
    await expect(executeNodeActions({ node, trigger: 'hover', mode: 'editor' })).resolves.toEqual({
      executed: false,
      success: true,
    });
  });

  it('runs in runtime mode', async () => {
    await expect(
      executeNodeActions({ node, trigger: 'click', mode: 'runtime' }),
    ).resolves.toMatchObject({
      executed: true,
      success: true,
    });
    expect(window.location.hash).toBe('#x');
  });
});

describe('forms do not submit in the editor', () => {
  function renderForm(context: RenderContext) {
    let form!: FormRuntimeContextValue;
    const Capture = () => {
      form = useFormRuntime()!;
      return null;
    };
    renderToString(
      <RenderContextProvider value={context}>
        <FormRuntimeProvider
          formId="checkout_form"
          nodeId="node_form"
          initialValues={{ name: 'Ali' }}
          actions={[
            {
              id: 'p',
              trigger: 'submit',
              enabled: true,
              steps: [{ id: 's', type: 'navigate', payload: { url: '#done' } }],
            },
          ]}
        >
          <Capture />
        </FormRuntimeProvider>
      </RenderContextProvider>,
    );
    return form;
  }

  beforeEach(() => {
    window.location.hash = '';
  });

  it('editor: no host onFormSubmit and no submit pipelines', async () => {
    const onFormSubmit = vi.fn();
    const form = renderForm({ onFormSubmit, renderMode: 'editor' });
    await expect(form.handleFormSubmit()).resolves.toBe(false);
    expect(onFormSubmit).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  it('runtime: submits as before', async () => {
    const onFormSubmit = vi.fn();
    const form = renderForm({ onFormSubmit, renderMode: 'runtime' });
    await expect(form.handleFormSubmit()).resolves.toBe(true);
    expect(onFormSubmit).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('#done');
  });
});

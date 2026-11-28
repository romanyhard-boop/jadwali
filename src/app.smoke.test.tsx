// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react';
import App from './App';

beforeAll(() => {
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 });
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.location.hash = '';
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

describe('App smoke test', () => {
  it('creates a table, edits a cell, deletes a row, and restores it from Trash', async () => {
    render(<App />);
    expect(screen.getByText('No tables yet')).toBeTruthy();

    fireEvent.click(screen.getAllByText('Create table')[0]);
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Budget' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await settle();

    expect(window.location.hash.startsWith('#/table/')).toBe(true);
    expect(screen.getAllByRole('rowheader').length).toBeGreaterThan(0);
    // date column header is present and localized
    expect(screen.getByText('Date & Time')).toBeTruthy();
    // every visible row shows a yyyy/MM/dd HH:mm stamp
    expect(document.body.textContent).toMatch(/\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/);

    // edit first cell via the grid layer
    const layer = screen.getAllByRole('gridcell')[0].parentElement!;
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} });
    fireEvent.pointerDown(layer, { clientX: 5, clientY: 5, pointerType: 'mouse', button: 0 });
    fireEvent.pointerUp(layer, { clientX: 5, clientY: 5, pointerType: 'mouse' });
    const editor = screen.getByLabelText('cell') as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: 'مرحبا' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    await act(async () => {});
    expect(screen.getByText('مرحبا')).toBeTruthy();

    // select the first row and delete it
    fireEvent.click(screen.getAllByRole('rowheader')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete row(s)' }));
    expect(screen.getByRole('status').textContent).toContain('moved to Trash');
    expect(screen.queryByText('مرحبا')).toBeNull();

    // open the trash and restore
    window.location.hash = '#/trash';
    await settle();
    expect(screen.getByText('Rows (1)')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0]);
    expect(screen.getByText('Trash is empty')).toBeTruthy();
  });

  it('renders settings in Arabic with RTL direction', async () => {
    window.location.hash = '#/settings';
    render(<App />);
    fireEvent.click(screen.getByText('العربية'));
    await act(async () => {});
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByText('الإعدادات')).toBeTruthy();
  });
});

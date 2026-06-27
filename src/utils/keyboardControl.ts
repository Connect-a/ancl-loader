export type OptionStepper = <T>(options: ReadonlyArray<T>, current: T) => T;

const NAVIGATION_KEYS = new Set([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const ACTIVATION_KEYS = new Set([' ', 'Enter']);

const BUTTON_INPUT_TYPES = ['button', 'submit', 'reset', 'image', 'file', 'color'];
const NAVIGATION_INPUT_TYPES = ['checkbox', 'radio', 'range'];
const NON_TEXT_INPUT_TYPES = [...BUTTON_INPUT_TYPES, ...NAVIGATION_INPUT_TYPES];

const POPUP_ROLES = ['combobox', 'listbox', 'option', 'menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio'];
const NAVIGATION_ROLES = ['slider', 'spinbutton', 'radio', 'radiogroup', 'checkbox', 'switch', 'tab', 'tablist', 'tree', 'treeitem', 'grid'];

const toRoleSelectors = (roles: ReadonlyArray<string>) => roles.map((role) => `[role="${role}"]`);
const toInputSelectors = (types: ReadonlyArray<string>) => types.map((type) => `input[type="${type}"]`);

const ALL_KEYS_CONTROL_SELECTOR = [
  `input:not(${NON_TEXT_INPUT_TYPES.map((type) => `[type="${type}"]`).join(', ')})`,
  'textarea',
  'select',
  '[role="textbox"]',
  ...toRoleSelectors(POPUP_ROLES),
].join(', ');
const NAVIGATION_CONTROL_SELECTOR = [
  ...toInputSelectors(NAVIGATION_INPUT_TYPES),
  ...toRoleSelectors(NAVIGATION_ROLES),
  'audio[controls]',
  'video[controls]',
].join(', ');
const ACTIVATION_CONTROL_SELECTOR = ['button', '[role="button"]', 'summary', ...toInputSelectors(BUTTON_INPUT_TYPES)].join(', ');
const ACTIVE_OVERLAY_CONTENT_SELECTOR = '.v-overlay--active .v-overlay__content';

const resolveHost = (event: KeyboardEvent, host: Element | null | undefined) => {
  if (host) return host;
  if (event.currentTarget instanceof Element) return event.currentTarget;
  return null;
};

const isOutsideHost = (owner: Element | null, host: Element | null) => {
  if (!owner) return false;
  if (!host) return true;
  return !owner.contains(host);
};

export const isKeyOwnedByControl = (event: KeyboardEvent, host?: Element | null): boolean => {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  const hostEl = resolveHost(event, host);
  const isOwnedBy = (selector: string) => isOutsideHost(target.closest(selector), hostEl);
  if (isOwnedBy(ACTIVE_OVERLAY_CONTENT_SELECTOR)) return true;
  if (isOwnedBy(ALL_KEYS_CONTROL_SELECTOR)) return true;
  if (NAVIGATION_KEYS.has(event.key) && isOwnedBy(NAVIGATION_CONTROL_SELECTOR)) return true;
  return ACTIVATION_KEYS.has(event.key) && isOwnedBy(ACTIVATION_CONTROL_SELECTOR);
};

export const getNextOption: OptionStepper = (options, current) => {
  const index = options.indexOf(current);
  return options[Math.min(index + 1, options.length - 1)] ?? current;
};

export const getPrevOption: OptionStepper = (options, current) => {
  const index = options.indexOf(current);
  if (index <= 0) return current;
  return options[index - 1] ?? current;
};

const OPTION_STEPPER_BY_KEY: Partial<Record<string, OptionStepper>> = {
  ArrowUp: getPrevOption,
  ArrowLeft: getPrevOption,
  ArrowDown: getNextOption,
  ArrowRight: getNextOption,
};

export const resolveOptionStepper = (key: string): OptionStepper | null => OPTION_STEPPER_BY_KEY[key] ?? null;

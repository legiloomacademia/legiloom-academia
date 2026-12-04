// The config and time modules, checked directly.
import { test, expect } from '@playwright/test';
import { slotLabel, slotMs, weekKey } from '../public/time.mjs';
import { DURATIONS, demoMode } from '../public/config.mjs';
import { validateForm, normPhone } from '../public/validate.mjs';
import { onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

test('time.mjs and config.mjs', () => {
  expect(slotLabel('2026-12-13@17')).toBe('Sun 13 Dec, 5:00 PM');
  expect(slotMs('2026-12-13@17')).toBe(Date.UTC(2026, 11, 13, 11, 30));
  expect(weekKey(Date.UTC(2026, 11, 13, 12))).toBe('2026-12-07');
  expect(DURATIONS).toEqual([10, 20]);
  expect(demoMode({})).toBe(false);
});

test('validate.mjs', () => {
  expect(Object.keys(validateForm('booking', {})).sort()).toEqual(['college', 'degree', 'doubt', 'duration', 'email', 'lang', 'name', 'phone', 'sem']);
  expect(validateForm('interest', { phone: '9811100001', email: 'a.b@gmail.com', price: '₹199' })).toEqual({});
  expect(normPhone('+91 98111 00001')).toBe('9811100001');
});

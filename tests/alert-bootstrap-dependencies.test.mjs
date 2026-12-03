import test from 'node:test';
import assert from 'node:assert/strict';
import {homeBootstrap} from './helpers/home-bootstrap.mjs';

test('general bootstrap does not depend on per-view alert callback identity', () => {
  const {effects, readers} = homeBootstrap('dashboard');
  const general = effects.find(effect => effect.calls.includes('refreshPlans'));
  assert.ok(general, 'general startup must load plans');
  assert.ok(!general.dependencies.includes(readers.refreshAlerts));
});

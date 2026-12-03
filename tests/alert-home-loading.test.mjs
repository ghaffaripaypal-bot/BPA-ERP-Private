import test from 'node:test';
import assert from 'node:assert/strict';
import {homeBootstrap} from './helpers/home-bootstrap.mjs';

test('actual Home boot on alerts starts only isolated alert projection plus notifications, never broad warehouse/plans', () => {
  assert.deepEqual(homeBootstrap('system-alerts').calls, ['refreshAlerts', 'refreshNotifications']);
});

test('Home skips broad warehouse data for the personal dashboard and loads it for ordinary dashboards and inventory', () => {
  const ownerId = 'usr-milad-zamani';
  assert.deepEqual(homeBootstrap('dashboard', ownerId).calls.sort(), ['refreshNotifications', 'refreshPlans']);
  const sharedReads = ['refreshNotifications', 'refreshPlans', 'refreshWarehouses'];
  assert.deepEqual(homeBootstrap('dashboard').calls.sort(), sharedReads);
  assert.deepEqual(homeBootstrap('warehouse', ownerId).calls.sort(), sharedReads);
});

export const QA_ROLE_TITLE = "ممیز جامع سامانه";

import {isSystemOwner} from './system-access.mjs';
import {qcRoleTitle} from './jk4-access-names.mjs';

export function isQaOwner(user) {
  return isSystemOwner(user);
}

export function isQcInspector(user) {
  return user?.roleTitle === qcRoleTitle || isQaOwner(user);
}
